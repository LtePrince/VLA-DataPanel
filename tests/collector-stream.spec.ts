import { expect, test } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";

test.use({ baseURL: "http://127.0.0.1:3216" });

const prefix = "/api/v1/collector/cameras/";
const contentType = 'multipart/x-mixed-replace; boundary="camera-frame_1"';
const frame = Buffer.concat([
  Buffer.from(
    "--camera-frame_1\r\nContent-Type: image/jpeg\r\nContent-Length: 4\r\n\r\n",
  ),
  Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
  Buffer.from("\r\n"),
]);
const paths: string[] = [];
let mode: "frame" | "redirect" | "blocked" | "invalid" | "live" | "stall" =
  "frame";
let active = 0;

const mock = createServer((req, res) => {
  paths.push(`${req.method} ${req.url}`);
  if (req.headers.cookie || req.headers.authorization) {
    res.writeHead(400).end();
    return;
  }
  if (mode === "redirect") {
    res.writeHead(302, { Location: "/unlisted" }).end();
    return;
  }
  if (mode === "blocked") {
    res
      .writeHead(409, { "Content-Type": "application/json" })
      .end('{"detail":"相机忙"}');
    return;
  }
  if (req.url?.endsWith("/snapshot")) {
    const camera = req.url.split("/").at(-2);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="vla-${camera}-20261228-123456-123456.zip"`,
      "Set-Cookie": "camera=private",
    });
    res.end(mode === "invalid" ? "not-a-zip" : Buffer.from("504b0304", "hex"));
    return;
  }
  res.writeHead(200, {
    "Content-Type":
      mode === "invalid" ? "multipart/x-mixed-replace" : contentType,
    "Set-Cookie": "camera=private",
  });
  if (mode === "live" || mode === "stall") {
    active++;
    res.on("close", () => {
      active--;
    });
    res.flushHeaders();
    if (mode === "live") res.write(frame);
    if (mode === "stall" && req.url === "/api/collection/cameras/wrist") {
      res.write(frame);
      const timer = setInterval(() => res.write("\r\n"), 500);
      res.on("close", () => clearInterval(timer));
    }
    return;
  }
  res.end(frame);
});

test.beforeAll(async () => {
  await once(mock.listen(3215, "127.0.0.1"), "listening");
});
test.beforeEach(() => {
  paths.length = 0;
  mode = "frame";
});
test.afterAll(async () => {
  mock.closeAllConnections();
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});

test("三路预览只转发固定路径，保留 MJPEG 边界和二进制内容", async ({
  request,
}) => {
  for (const camera of ["wrist", "wrist-full", "gemini", "depth"]) {
    const res = await request.get(prefix + camera, {
      headers: { Cookie: "client=private", Authorization: "Bearer ignored" },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe(contentType);
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["cross-origin-resource-policy"]).toBe("same-origin");
    expect(res.headers()["set-cookie"]).toBeUndefined();
    expect(await res.body()).toEqual(frame);
  }
  expect(paths).toEqual([
    "GET /api/collection/cameras/wrist",
    "GET /api/collection/cameras/wrist-full",
    "GET /api/collection/cameras/gemini",
    "GET /api/collection/cameras/depth",
  ]);
});

test("快照只代理指定镜头的同源下载，保留文件名并拒绝无效数据", async ({
  request,
}) => {
  const path = prefix + "wrist/snapshot";
  expect((await request.head(path)).status()).toBe(405);
  expect((await request.post(path)).status()).toBe(405);
  expect((await request.get(path + "?camera=gemini")).status()).toBe(400);
  expect((await request.get(prefix + "wrist-full/snapshot")).status()).toBe(
    400,
  );
  expect((await request.get(prefix + "invalid/snapshot")).status()).toBe(400);
  expect(
    (
      await request.get(path, { headers: { Origin: "https://example.com" } })
    ).status(),
  ).toBe(403);
  expect(paths).toEqual([]);
  const reply = await request.get(path, {
    headers: { Cookie: "client=private", Authorization: "Bearer ignored" },
  });
  expect(reply.status()).toBe(200);
  expect(reply.headers()["content-type"]).toBe("application/zip");
  expect(reply.headers()["content-disposition"]).toBe(
    'attachment; filename="vla-wrist-20261228-123456-123456.zip"',
  );
  expect(reply.headers()["set-cookie"]).toBeUndefined();
  expect(reply.headers()["cache-control"]).toContain("no-store");
  expect(await reply.body()).toEqual(Buffer.from("504b0304", "hex"));
  mode = "invalid";
  expect((await request.get(path)).status()).toBe(502);
  mode = "redirect";
  expect((await request.get(path)).status()).toBe(502);
  mode = "blocked";
  const blocked = await request.get(path);
  expect(blocked.status()).toBe(409);
  expect(await blocked.json()).toEqual({ error: "相机忙" });
});

test("拒绝非白名单相机、带参数、跨源和非 GET 请求", async ({ request }) => {
  const path = prefix + "wrist";
  for (const camera of ["front", "constructor", "wrist?url=elsewhere"]) {
    expect((await request.get(prefix + camera)).status()).toBe(400);
  }
  for (const headers of [
    { Origin: "https://example.com" },
    { "Sec-Fetch-Site": "cross-site" },
    { "Sec-Fetch-Site": "same-site" },
  ] as Record<string, string>[]) {
    expect((await request.get(path, { headers })).status()).toBe(403);
  }
  expect((await request.head(path)).status()).toBe(405);
  expect((await request.post(path)).status()).toBe(405);
  expect(paths).toEqual([]);
});

test("拒绝重定向和缺少 boundary 的伪视频，保留相机占用状态", async ({
  request,
}) => {
  const path = prefix + "gemini";
  mode = "redirect";
  expect((await request.get(path)).status()).toBe(502);
  expect(paths).toEqual(["GET /api/collection/cameras/gemini"]);
  mode = "invalid";
  expect((await request.get(path)).status()).toBe(502);
  mode = "blocked";
  expect((await request.get(path)).status()).toBe(409);
});

test("在上游关闭前即可收到画面，客户端断开后停止转发", async ({ baseURL }) => {
  mode = "live";
  const abort = new AbortController();
  try {
    const response = await fetch(baseURL + prefix + "wrist", {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]),
    });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const { value } = await reader.read();
    expect(value?.length).toBeGreaterThan(0);
    expect(active).toBe(1);
  } finally {
    abort.abort();
  }
  await expect.poll(() => active).toBe(0);
});

test("首帧未到或后续只有心跳时超时并释放连接", async ({ request }) => {
  mode = "stall";
  const [empty, stuck] = await Promise.all([
    request.get(prefix + "depth", { timeout: 12000 }),
    request.get(prefix + "wrist", { timeout: 12000 }),
  ]);
  expect(empty.status()).toBe(504);
  expect(stuck.status()).toBe(200);
  expect((await stuck.body()).subarray(0, frame.length)).toEqual(frame);
  await expect.poll(() => active).toBe(0);
});
