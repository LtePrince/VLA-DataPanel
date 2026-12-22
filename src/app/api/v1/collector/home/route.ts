import { backendOrigin, queryRoute } from "@/lib/server/query";

export const GET = queryRoute("collectionHome");

export async function POST(request: Request) {
  const url = new URL(request.url);
  const headers = { "Cache-Control": "no-store" };
  const fail = (status: number, error: string) =>
    Response.json({ error }, { status, headers });
  if (
    request.headers.get("origin") !==
      `${url.protocol}//${request.headers.get("host") ?? url.host}` ||
    (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin"
  )
    return fail(403, "仅接受同源请求");
  if (
    url.search ||
    request.headers.has("transfer-encoding") ||
    Number(request.headers.get("content-length")) > 2048 ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return fail(400, "无效的设置请求");
  const input = await request.json().catch(() => null);
  if (
    !input ||
    input.confirmed !== true ||
    typeof input.revision !== "string" ||
    Object.keys(input).length !== 4 ||
    ![input.home_deg, input.via_deg].every(
      (group) =>
        Array.isArray(group) &&
        group.length === 7 &&
        group.every(Number.isFinite),
    )
  )
    return fail(400, "请确认 HOME 与途经点的七轴角度");
  const base = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!base) return fail(503, "未配置 DataCenter");
  try {
    const response = await fetch(new URL("/api/collection/home", base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    return Response.json(await response.json(), {
      status: response.status,
      headers,
    });
  } catch {
    return fail(502, "保存结果未知，请重新读取 HOME 设置");
  }
}
