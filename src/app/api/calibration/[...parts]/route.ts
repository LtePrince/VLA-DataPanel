import { backendOrigin } from "@/lib/server/query";

const valid =
  /^(?:state|active|history|preview\/(?:wrist|color|depth)|reference\/P[1-6]|history\/CAL-\d{8}-\d{6}-[a-f0-9]{8}\/(?:download|P[1-6]\/(?:wrist|color|depth|raw)))$/;
const headers = { "Cache-Control": "no-store" };
const fail = (status: number, error: string) =>
  Response.json({ detail: error }, { status, headers });

async function handle(
  req: Request,
  ctx: RouteContext<"/api/calibration/[...parts]">,
) {
  const parts = (await ctx.params).parts;
  const path = parts.join("/");
  const post = req.method === "POST";
  if (
    (!post && req.method !== "GET") ||
    parts.some((x) => x.includes("/")) ||
    !(post ? path === "actions" : valid.test(path))
  )
    return fail(404, "未知标定操作");
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (
    url.search ||
    req.headers.get("sec-fetch-site") === "cross-site" ||
    ((origin || post) &&
      origin !== url.protocol + "//" + (req.headers.get("host") ?? url.host))
  )
    return fail(403, "仅接受同源请求");
  const configured = process.env.DATACENTER_BACKEND_URL?.trim();
  const demo = backendOrigin(process.env.CALIBRATION_DEMO_URL);
  const base = configured ? backendOrigin(configured) : demo;
  if (!base || (!configured && new URL(base).hostname !== "127.0.0.1"))
    return fail(503, "标定服务未连接，请启动本地标定演示或配置 DataCenter");
  let body: string | undefined;
  if (post) {
    const size = Number(req.headers.get("content-length"));
    if (
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > 512 ||
      req.headers.has("transfer-encoding") ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return fail(400, "请求格式无效");
    const data = await req.json().catch(() => null);
    if (!data || typeof data !== "object" || data.demo !== !configured)
      return fail(409, "设备来源已切换，请刷新页面");
    delete data.demo;
    body = JSON.stringify(data);
  }
  try {
    const res = await fetch(new URL("/api/calibration/" + path, base), {
      method: req.method,
      body,
      headers: post ? { "Content-Type": "application/json" } : {},
      signal: AbortSignal.timeout(post ? 15000 : 9000),
      cache: "no-store",
      redirect: "error",
    });
    const type = res.headers.get("content-type")?.split(";")[0];
    if (!res.ok) {
      const detail = (await res.json().catch(() => null))?.detail;
      return fail(
        res.status,
        typeof detail === "string" ? detail : "无法读取标定数据",
      );
    }
    const expected = path.endsWith("/download")
      ? "application/zip"
      : path.endsWith("/raw")
        ? "image/png"
        : parts.length > 1
          ? "image/jpeg"
          : "application/json";
    if (type !== expected) return fail(502, "标定服务响应异常");
    return new Response(res.body, {
      headers: {
        ...headers,
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        ...(type === "application/zip"
          ? {
              "Content-Disposition":
                'attachment; filename="' + parts[1] + '.zip"',
            }
          : {}),
      },
    });
  } catch {
    return fail(502, "标定服务未响应，请核对当前任务");
  }
}
export { handle as GET, handle as POST };
