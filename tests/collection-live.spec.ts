import { expect, test, type Page } from "@playwright/test";
import { once } from "node:events";
import { createServer } from "node:http";
import type { CollectorState } from "../src/lib/collector";

test.use({ baseURL: "http://127.0.0.1:3217" });

const preset = {
  name: "camdown_20261202",
  label: "相机朝下",
  home_deg: [-90, -63.85, 0, 110.23, 0, 0, 8.62],
  via_deg: [-90, -72.08, 0, 109.45, 0, 0, 17.64],
};
const revision = "a".repeat(64);
const cameras = [
  "/api/collection/cameras/wrist",
  "/api/collection/cameras/gemini",
  "/api/collection/cameras/depth",
];
const streams = new Set<string>();
const writes: { path: string; body: Record<string, unknown> }[] = [];
let frame: Buffer;
let current = preset;
let shadowState: CollectorState["shadow"]["state"] = "off";
let recording = false;
let offline = false;
let occupied = false;
let ready = true;
let refuse = false;
let polls = 0;

function snapshot(): CollectorState {
  const shadow = shadowState === "on";
  return {
    session: recording ? "session-ui" : null,
    state: recording ? "recording" : "idle",
    text: recording ? "正在录制" : "空闲",
    ep: recording ? 1 : 0,
    ep_saved: 0,
    ep_time: recording ? 1.5 : null,
    error: null,
    shadow: {
      state: shadowState,
      busy: shadowState === "starting" || shadowState === "stopping",
      gripper_configured: false,
      msg: "",
    },
    preview: {
      enabled: true,
      user_on: true,
      wrist: true,
      gemini: ready,
      error: null,
    },
    control: {
      left: {
        held: shadow || occupied,
        pid: occupied ? 316 : shadow ? 112 : null,
        owned: shadow && !occupied,
      },
      right: { held: shadow, pid: shadow ? 123 : null, owned: shadow },
    },
  };
}

// 本机模拟 DataCenter 和三个持续发送画面的 MJPEG 端点。
const mock = createServer(async (req, res) => {
  const path = req.url ?? "";
  if (req.method === "GET" && cameras.includes(path)) {
    streams.add(path);
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
    });
    res.write(frame);
    const timer = setInterval(() => res.write(frame), 100);
    res.on("close", () => clearInterval(timer));
    return;
  }

  res.setHeader("Content-Type", "application/json");
  if (req.method === "POST") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    writes.push({ path, body });
    if (path.startsWith("/api/collection/actions/")) {
      if (refuse) {
        res.writeHead(409).end(JSON.stringify({ detail: "模拟采集台繁忙" }));
        return;
      }
      const action = path.split("/").pop();
      if (action === "shadow_on") shadowState = "on";
      if (action === "shadow_off") shadowState = "off";
      if (action === "start") recording = true;
      if (action === "stop") recording = false;
      res.writeHead(202).end(JSON.stringify({ accepted: true }));
      return;
    }
    if (path === "/api/collection/home") {
      current = {
        name: "manual",
        label: "自定义 HOME",
        home_deg: body.home_deg,
        via_deg: body.via_deg,
      };
    }
  }

  if (path === "/api/collection/home") {
    res.end(
      JSON.stringify({
        current,
        versions: [preset],
        revision: current === preset ? revision : "b".repeat(64),
      }),
    );
  } else if (path === "/api/collection/state") {
    polls++;
    if (offline)
      res.writeHead(503).end(JSON.stringify({ error: "采集服务断开" }));
    else res.end(JSON.stringify(snapshot()));
  } else {
    res.writeHead(404).end("{}");
  }
});

test.beforeAll(async () => {
  await once(mock.listen(3218, "127.0.0.1"), "listening");
});
test.beforeEach(async ({ page }) => {
  current = preset;
  shadowState = "off";
  recording = offline = refuse = occupied = false;
  ready = true;
  polls = writes.length = 0;
  streams.clear();
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 9;
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const image = Buffer.from(jpeg, "base64");
  frame = Buffer.concat([
    Buffer.from(
      `--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${image.length}\r\n\r\n`,
    ),
    image,
    Buffer.from("\r\n"),
  ]);
});
test.afterAll(async () => {
  mock.closeAllConnections();
  await new Promise<void>((resolve) => mock.close(() => resolve()));
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function shadowLight(page: Page, label: string) {
  return page.getByRole("img", { name: `影子模式：${label}`, exact: true });
}

async function openCollection(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 840 });
  await page.goto("/collection", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("现场模式", { exact: true })).toBeVisible();
  const images = page.locator("main img");
  await expect(images).toHaveCount(3);
  await expect
    .poll(() =>
      images.evaluateAll((items) =>
        items.map((img) => (img as HTMLImageElement).naturalWidth),
      ),
    )
    .toEqual([16, 16, 16]);
  expect(streams).toEqual(new Set(cameras));
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width);
  expect(writes).toEqual([]);
}

async function confirmAction(page: Page, action: string, confirm: string) {
  const dialog = page.getByRole("dialog");
  const before = writes.length;
  await button(page, action).click();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toHaveLength(before);
  await button(page, action).click();
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
  await expect.poll(() => writes.length).toBe(before + 1);
  await expect(dialog).toBeHidden();
}

test("移动端展示三路视频，保存人工 HOME 不触发运动", async ({ page }) => {
  await openCollection(page, 375);
  await button(page, "设置 HOME 点").click();
  const dialog = page.getByRole("dialog");
  const joint = dialog.getByLabel("J1 HOME 角度", { exact: true });
  await expect(joint).toHaveValue(/^-90(?:\.0+)?$/);
  await joint.fill("-89");
  expect(writes).toEqual([]);
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "保存设置", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([
    {
      path: "/api/collection/home",
      body: {
        home_deg: [-89, ...preset.home_deg.slice(1)],
        via_deg: preset.via_deg,
        revision,
        confirmed: true,
      },
    },
  ]);
});

test("上游返回繁忙后只轮询状态，不重发采集命令", async ({ page }) => {
  shadowState = "on";
  refuse = true;
  await openCollection(page);
  await button(page, "开始采集").click();
  await expect(page.getByText(/模拟采集台繁忙/)).toBeVisible();
  const before = polls;
  await expect.poll(() => polls).toBeGreaterThan(before + 1);
  expect(writes).toEqual([
    {
      path: "/api/collection/actions/start",
      body: { session: null, confirmed: false },
    },
  ]);
});

test("现场确认开启影子、回 HOME、启停采集和停止影子互相独立", async ({
  page,
}) => {
  await openCollection(page);
  await expect(shadowLight(page, "未开启")).toBeVisible();
  await expect(page.getByText("未开启", { exact: true })).toHaveCount(0);
  const removed = /仅双臂跟随|请先开启影子模式/;
  await expect(page.getByText(removed)).toHaveCount(0);
  await expect(page.getByTitle(removed)).toHaveCount(0);
  await expect(button(page, "开始采集")).toBeDisabled();
  await confirmAction(page, "开始影子模式", "确认开启");
  await expect(shadowLight(page, "跟随中")).toBeVisible();
  await expect(page.getByText(removed)).toHaveCount(0);
  await expect(button(page, "开始采集")).toBeEnabled();
  const returning = page.waitForRequest(
    (req) =>
      req.method() === "POST" &&
      req.url().endsWith("/api/v1/collector/actions/return_home"),
  );
  await confirmAction(page, "回 HOME", "确认回 HOME");
  expect((await returning).postDataJSON()).toMatchObject({
    revision,
    confirmed: true,
  });
  await button(page, "开始采集").click();
  await expect(button(page, "停止采集")).toBeEnabled();
  await expect(button(page, "停止影子模式")).toBeDisabled();
  await confirmAction(page, "停止采集", "确认停止");
  await expect(button(page, "开始采集")).toBeEnabled();
  expect(shadowState).toBe("on");
  await confirmAction(page, "停止影子模式", "确认停止");
  await expect(button(page, "开始影子模式")).toBeEnabled();
  await expect(shadowLight(page, "未开启")).toBeVisible();
  await expect(button(page, "开始采集")).toBeDisabled();
  const confirmed = { session: null, confirmed: true };
  expect(writes).toEqual([
    { path: "/api/collection/actions/shadow_on", body: confirmed },
    {
      path: "/api/collection/actions/return_home",
      body: { ...confirmed, revision },
    },
    {
      path: "/api/collection/actions/start",
      body: { session: null, confirmed: false },
    },
    {
      path: "/api/collection/actions/stop",
      body: { session: "session-ui", confirmed: true },
    },
    { path: "/api/collection/actions/shadow_off", body: confirmed },
  ]);
});

test("操作受理后保持按钮禁用，直到读到新状态", async ({ page }) => {
  shadowState = "on";
  await openCollection(page);
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/v1/collector/state", async (route) => {
    if (recording) await gate.promise;
    await route.continue();
  });
  const accepted = page.waitForResponse(
    (res) => res.url().endsWith("/actions/start") && res.status() === 202,
  );
  await button(page, "开始采集").click();
  await accepted;
  try {
    await expect(button(page, "开始采集")).toBeDisabled();
    await expect(button(page, "停止影子模式")).toBeDisabled();
    await expect(button(page, "回 HOME")).toBeDisabled();
  } finally {
    gate.resolve();
  }
  await expect(button(page, "停止采集")).toBeEnabled();
  expect(writes).toHaveLength(1);
});

test("影子模式切换和异常时更新信号灯并禁止采集", async ({ page }) => {
  shadowState = "starting";
  await openCollection(page);
  const toggle = page.getByRole("button", { name: /影子模式/ });
  await expect(shadowLight(page, "启动中")).toBeVisible();
  await expect(toggle).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  shadowState = "stopping";
  await expect(shadowLight(page, "停止中")).toBeVisible();
  await expect(toggle).toBeDisabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  shadowState = "error";
  await expect(shadowLight(page, "异常")).toBeVisible();
  await expect(button(page, "开始采集")).toBeDisabled();
  expect(writes).toEqual([]);
});

test("采集服务失联时禁用操作，不回退到模拟采集，恢复后只读重连", async ({
  page,
}) => {
  await openCollection(page);
  await expect(button(page, "开始影子模式")).toBeEnabled();
  offline = true;
  await expect(shadowLight(page, "状态未知")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "开始影子模式", disabled: false }),
  ).toHaveCount(0);
  await expect(button(page, "开始模拟采集")).toHaveCount(0);
  await expect(page.getByText("现场模式", { exact: true })).toBeVisible();
  offline = false;
  await expect(button(page, "开始影子模式")).toBeEnabled({ timeout: 10000 });
  expect(writes).toEqual([]);
});

test("外部占锁禁用影子与回 HOME，画面未就绪时不能采集", async ({ page }) => {
  occupied = true;
  await openCollection(page);
  await expect(button(page, "开始影子模式")).toBeDisabled();
  await expect(button(page, "回 HOME")).toBeDisabled();
  shadowState = "on";
  ready = occupied = false;
  await expect(button(page, "停止影子模式")).toBeEnabled();
  await expect(button(page, "开始采集")).toBeDisabled();
  ready = true;
  await expect(button(page, "开始采集")).toBeEnabled();
  expect(writes).toEqual([]);
});
