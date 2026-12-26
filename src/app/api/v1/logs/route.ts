import { decodeCursor, readJournal } from "@/lib/server/journal";
import { backendOrigin } from "@/lib/server/query";

const headers = { "Cache-Control": "no-store" };
function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

export async function GET(request: Request) {
  if (request.method !== "GET") return fail(405, "只支持 GET");
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? url.host;
  if (
    (origin && origin !== `${url.protocol}//${host}`) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return fail(403, "仅接受同源请求");

  const params = url.searchParams;
  const source = params.get("source");
  const after = params.has("after");
  const token = params.get("after") ?? params.get("before");
  const cursor = token === null ? null : decodeCursor(token);
  if (
    (source !== "datacenter" && source !== "datapanel") ||
    (token !== null && !cursor) ||
    params.size !== (cursor ? 2 : 1)
  )
    return fail(400, "日志来源或翻页参数无效");

  const base = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (
    !base ||
    !["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname)
  )
    return fail(503, "请在 DataCenter 所在主机配置本机服务地址后查看日志");

  try {
    const page = await readJournal(source, after, cursor, request.signal);
    if (!page) return fail(410, "历史记录已过期，请重新加载最新日志");
    return Response.json(page, { headers });
  } catch {
    return fail(503, "无法读取服务日志，请检查本机用户的 journal 访问权限");
  }
}
