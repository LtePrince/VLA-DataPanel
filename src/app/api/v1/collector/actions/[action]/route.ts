import {
  collectorActions,
  needsConfirmation,
  type CollectorAction,
} from "@/lib/collector";
import { isProduct, products, type Product } from "@/lib/products";
import { backendOrigin } from "@/lib/server/query";

const headers = { "Cache-Control": "no-store" };

function error(status: number, message: string) {
  return Response.json({ error: message }, { status, headers });
}

function validInput(
  input: unknown,
  action: CollectorAction,
): input is {
  session: string | null;
  confirmed: boolean;
  revision?: string;
  resume_shadow?: true;
  product?: Product;
} {
  if (
    !input ||
    typeof input !== "object" ||
    !("session" in input) ||
    !(
      input.session === null ||
      (typeof input.session === "string" && input.session.trim())
    ) ||
    !("confirmed" in input) ||
    typeof input.confirmed !== "boolean"
  )
    return false;
  const count = Object.keys(input).length;
  if (action === "return_home") {
    return (
      ("resume_shadow" in input
        ? input.resume_shadow === true && count === 4
        : count === 3) &&
      "revision" in input &&
      typeof input.revision === "string" &&
      !!input.revision.trim()
    );
  }
  if (action === "start" && "product" in input) {
    const { product } = input;
    return (
      count === 3 &&
      isProduct(product) &&
      Object.keys(product).length === 2 &&
      products.some(
        ({ id, name }) => id === product.id && name === product.name,
      )
    );
  }
  return count === 2;
}

export async function POST(
  request: Request,
  context: RouteContext<"/api/v1/collector/actions/[action]">,
) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const site = request.headers.get("sec-fetch-site");
  if (
    request.headers.get("origin") !== `${url.protocol}//${host}` ||
    (site && site !== "same-origin")
  )
    return error(403, "仅接受同源请求");

  const { action: name } = await context.params;
  const action = collectorActions.find((item) => item === name);
  if (!action || url.search) return error(400, "不支持的操作或参数");
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return error(415, "请使用 JSON 请求");
  const size = Number(request.headers.get("content-length"));
  if (request.headers.has("transfer-encoding") || size > 512)
    return error(413, "请求体过大或分块传输");
  if (!Number.isInteger(size) || size <= 0) return error(400, "缺少请求体");
  const input: unknown = await request.json().catch(() => null);
  if (!validInput(input, action))
    return error(400, "请提供当前会话、确认状态及所需版本");
  if (needsConfirmation(undefined, action) && !input.confirmed)
    return error(409, "操作需要现场确认");
  const base = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!base) return error(503, "数据中心地址未配置或无效");

  // DataCenter 在同一个操作中核对现场状态、会话、控制锁和 HOME 版本。
  const timeout = AbortSignal.timeout(60000);
  try {
    const result = await fetch(
      new URL(`/api/collection/actions/${action}`, base),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([request.signal, timeout]),
      },
    );
    const reply = await result.json();
    if (!reply || typeof reply !== "object" || Array.isArray(reply))
      return error(502, "无法确认执行结果，请核对现场状态");
    if (!result.ok) {
      const reason = [reply.detail, reply.error, reply.message].find(
        (v) => typeof v === "string" && v.trim(),
      );
      return error(result.status, reason || "数据中心未接受操作");
    }
    return Response.json(reply, { status: result.status, headers });
  } catch {
    if (request.signal.aborted) return error(499, "请求已取消");
    return error(
      timeout.aborted ? 504 : 502,
      "无法确认执行结果，请核对现场状态",
    );
  }
}
