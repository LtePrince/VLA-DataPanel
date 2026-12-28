import { replayApi } from "@/lib/api/routes";
import { isReplay, validReplayRequest } from "@/lib/replay";
import { backendOrigin } from "@/lib/server/query";

const headers = { "Cache-Control": "no-store" };

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

export async function POST(
  request: Request,
  context: RouteContext<"/api/replay/[action]">,
) {
  const { action } = await context.params;
  const url = new URL(request.url);
  if (
    request.headers.get("origin") !==
      `${url.protocol}//${request.headers.get("host") ?? url.host}` ||
    (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin"
  )
    return fail(403, "仅接受同源请求");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return fail(415, "仅接受 JSON 请求");
  const size = Number(request.headers.get("content-length"));
  if (
    url.search ||
    request.headers.has("transfer-encoding") ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 256
  )
    return fail(400, "无效的回放请求");
  const body: unknown = await request.json().catch(() => null);
  if (!validReplayRequest(action, body))
    return fail(400, "请核对回放编号并确认操作");
  const origin = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!origin) return fail(503, "未配置 DataCenter");
  const unknown = "回放指令结果未确认，请核对现场状态";
  try {
    const response = await fetch(new URL(`${replayApi}/${action}`, origin), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
    });
    const data = await response.json();
    if (!response.ok)
      return fail(
        response.status,
        typeof data?.detail === "string" ? data.detail : unknown,
      );
    if (
      ![200, 202].includes(response.status) ||
      !isReplay(data) ||
      ("session_id" in body
        ? data.session_id !== body.session_id
        : data.job_id !== body.job_id)
    )
      return fail(502, unknown);
    return Response.json(data, { status: response.status, headers });
  } catch {
    return fail(502, unknown);
  }
}
