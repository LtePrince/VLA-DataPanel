import { armApi } from "@/lib/api/routes";
import { validModeRequest } from "@/lib/armMode";
import { backendOrigin } from "@/lib/server/query";

const headers = { "Cache-Control": "no-store" };
function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

export async function POST(
  request: Request,
  context: RouteContext<"/api/arms/[side]/mode">,
) {
  const url = new URL(request.url);
  if (
    request.headers.get("origin") !==
      `${url.protocol}//${request.headers.get("host") ?? url.host}` ||
    (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin"
  )
    return failure(403, "仅接受同源请求");
  const { side } = await context.params;
  if ((side !== "left" && side !== "right") || url.search)
    return failure(400, "无效的机械臂或参数");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return failure(415, "仅接受 JSON 请求");
  const size = Number(request.headers.get("content-length"));
  if (
    request.headers.has("transfer-encoding") ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 512
  )
    return failure(400, "无效的请求体");
  const body: unknown = await request.json().catch(() => null);
  if (!validModeRequest(body)) return failure(400, "请确认目标模式与速度比例");
  const base = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!base) return failure(503, "未配置 DataCenter");
  const unknown = "切换结果未确认，请核对机械臂反馈";
  try {
    const result = await fetch(new URL(armApi.mode(side), base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
    });
    const reply = await result.json();
    if (!result.ok)
      return failure(
        result.status,
        typeof reply?.detail === "string" ? reply.detail : unknown,
      );
    if (
      result.status !== 200 ||
      reply?.control_mode !== body.control_mode ||
      reply?.mode_feedback !== body.mode_feedback
    )
      return failure(502, unknown);
    return Response.json(
      { control_mode: reply.control_mode, mode_feedback: reply.mode_feedback },
      { headers },
    );
  } catch {
    return failure(502, unknown);
  }
}
