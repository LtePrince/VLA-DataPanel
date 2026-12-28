import "server-only";
import { armApi, calibrationApi, replayApi } from "@/lib/api/routes";

const queries = {
  leftJoints: { env: "DATACENTER_BACKEND_URL", path: armApi.joints("left") },
  rightJoints: { env: "DATACENTER_BACKEND_URL", path: armApi.joints("right") },
  leftParameters: {
    env: "DATACENTER_BACKEND_URL",
    path: armApi.parameters("left"),
    method: "POST",
  },
  rightParameters: {
    env: "DATACENTER_BACKEND_URL",
    path: armApi.parameters("right"),
    method: "POST",
  },
  collectorState: {
    env: "DATACENTER_BACKEND_URL",
    path: "/api/collection/state",
  },
  collectionHome: {
    env: "DATACENTER_BACKEND_URL",
    path: "/api/collection/home",
  },
  gripperCalibration: { env: "DATACENTER_BACKEND_URL", path: calibrationApi },
  replay: { env: "DATACENTER_BACKEND_URL", path: replayApi },
  managerOverview: { env: "MANAGER_BACKEND_URL", path: "/api/overview" },
  recording: { env: "MANAGER_BACKEND_URL", path: "/api/rec" },
} as const;
type Query = keyof typeof queries;

export function backendOrigin(value?: string) {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    return null;
  return url.origin;
}

function error(status: number, message: string) {
  return Response.json(
    { error: message },
    {
      status,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

export function queryRoute(name: Query) {
  const query = queries[name];
  const { env, path } = query;
  const method = "method" in query ? query.method : "GET";
  return async function handle(request: Request) {
    // Next.js 默认也会让 HEAD 进入 GET。
    if (request.method !== method)
      return new Response(null, { status: 405, headers: { Allow: method } });
    const incoming = new URL(request.url);
    const origin = request.headers.get("origin");
    const host = request.headers.get("host") ?? incoming.host;
    if (
      (origin && origin !== `${incoming.protocol}//${host}`) ||
      request.headers.get("sec-fetch-site") === "cross-site"
    )
      return error(403, "仅接受同源请求");

    // 参数查询会触发 CAN 请求，只允许从本站显式发起的空 POST。
    if (method === "POST") {
      if (!origin) return error(403, "仅接受同源请求");
      if (
        request.headers.has("transfer-encoding") ||
        Number(request.headers.get("content-length")) !== 0
      )
        return error(400, "该查询不接受请求体");
    }
    const params = incoming.searchParams;
    const id = params.get("id");
    if (name === "recording") {
      if (
        params.size !== 1 ||
        !id?.trim() ||
        id.includes("..") ||
        id.includes("/") ||
        id.includes("\\")
      ) {
        return error(400, "请提供一个有效的录像 id");
      }
    } else if (params.size) {
      return error(400, "该查询不接受参数");
    }

    const base = backendOrigin(process.env[env]);
    if (!base) return error(503, "上游服务地址未配置或无效");
    const target = new URL(path, base);
    if (id) target.searchParams.set("id", id);
    const timeout = AbortSignal.timeout(
      env === "DATACENTER_BACKEND_URL" ? 1_500 : 10_000,
    );
    try {
      const response = await fetch(target, {
        method,
        headers: { Accept: "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([request.signal, timeout]),
      });
      if (response.status === 204)
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store" },
        });
      return Response.json(await response.json(), {
        status: response.status,
        headers: { "Cache-Control": "no-store" },
      });
    } catch {
      if (request.signal.aborted) return new Response(null, { status: 499 });
      if (timeout.aborted) return error(504, "上游服务响应超时");
      return error(502, "上游服务不可用或未返回 JSON");
    }
  };
}
