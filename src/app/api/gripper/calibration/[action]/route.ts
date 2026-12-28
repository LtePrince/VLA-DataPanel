import { calibrationApi } from "@/lib/api/routes";
import {
  isCalibration,
  validCalibrationCommand,
} from "@/lib/gripperCalibration";
import { backendOrigin } from "@/lib/server/query";

const headers = { "Cache-Control": "no-store" };
function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

export async function POST(
  request: Request,
  context: RouteContext<"/api/gripper/calibration/[action]">,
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
    return fail(400, "无效的标定请求");
  const body: unknown = await request.json().catch(() => null);
  if (!validCalibrationCommand(action, body))
    return fail(400, "请确认标定操作和任务编号");
  const origin = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!origin) return fail(503, "未配置 DataCenter");
  const unknown = "操作结果未确认，请查询标定状态";
  try {
    const response = await fetch(
      new URL(`${calibrationApi}/${action}`, origin),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
      },
    );
    const data = await response.json();
    if (!response.ok)
      return fail(
        response.status,
        typeof data?.detail === "string" ? data.detail : unknown,
      );
    const expected = action === "save" || action === "discard" ? 200 : 202;
    if (
      response.status !== expected ||
      !isCalibration(data) ||
      (action === "speed" && data.kind !== "speed")
    )
      return fail(502, unknown);
    return Response.json(data, { status: response.status, headers });
  } catch {
    return fail(502, unknown);
  }
}
