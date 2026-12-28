import "server-only";
import {
  isDeleteResult,
  isRecordings,
  isSelection,
  isSessionId,
} from "@/lib/recordings";
import { backendOrigin } from "@/lib/server/query";

type Action = "list" | "download" | "delete";

const headers = {
  "Cache-Control": "no-store, no-transform",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

function mediaType(message: Request | Response) {
  return message.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
}

async function selection(request: Request, action: Action, id?: string) {
  if (id !== undefined && !isSessionId(id))
    return fail(400, "采集记录编号无效");
  if (request.method === "GET") return id ? [id] : [];
  const length = Number(request.headers.get("content-length"));
  if (
    request.headers.has("transfer-encoding") ||
    !Number.isInteger(length) ||
    length < 1 ||
    length > 1024 * 1024
  )
    return fail(400, "采集记录请求体无效");

  const type = mediaType(request);
  if (action === "download") {
    if (
      type !== "application/x-www-form-urlencoded" &&
      type !== "multipart/form-data"
    )
      return fail(415, "批量下载仅接受表单");
    const form = await request.formData().catch(() => null);
    if (!form || [...form.keys()].some((key) => key !== "session_ids"))
      return fail(400, "下载表单无效");
    const ids = form.getAll("session_ids");
    return isSelection(ids) ? ids : fail(400, "下载记录编号无效或重复");
  }

  if (type !== "application/json") return fail(415, "删除仅接受 JSON 请求");
  const body = await request.json().catch(() => null);
  if (body?.confirmed !== true || Object.keys(body).length !== (id ? 1 : 2))
    return fail(400, "请确认要删除的采集记录");
  if (id) return [id];
  const ids: unknown = body.session_ids;
  return isSelection(ids) ? ids : fail(400, "删除记录编号无效或重复");
}

async function archive(response: Response, filename: string) {
  const disposition = response.headers.get("content-disposition") ?? "";
  const name = /^attachment;\s*filename=(?:"([^"]+)"|([^\s;]+))$/i.exec(
    disposition,
  );
  if (
    !response.body ||
    mediaType(response) !== "application/zip" ||
    (name?.[1] ?? name?.[2]) !== filename
  ) {
    await response.body?.cancel();
    return fail(502, "采集服务未返回有效的 ZIP 附件");
  }
  // 直接交给 Next.js 转发。下游取消读取时同步取消上游，整个文件无需进入内存。
  const output = new Headers({
    ...headers,
    "Content-Type": "application/zip",
    "Content-Disposition": disposition,
    "X-Accel-Buffering": "no",
  });
  const size = response.headers.get("content-length");
  if (size && !response.headers.has("content-encoding"))
    output.set("Content-Length", size);
  return new Response(response.body, { headers: output });
}

export async function recordingsRequest(
  request: Request,
  action: Action,
  id?: string,
) {
  // Next.js 默认将 HEAD 送入 GET。探活不应发起打包或占用下载任务。
  if (request.method === "HEAD")
    return new Response(null, {
      status: 405,
      headers: { ...headers, Allow: "GET" },
    });
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const read = request.method === "GET";
  if (
    ((!read || origin !== null) && origin !== `${url.protocol}//${host}`) ||
    (site !== null && site !== "same-origin" && !(read && site === "none"))
  )
    return fail(403, "仅接受同源请求");
  if (url.search) return fail(400, "采集记录接口不接受查询参数");
  const ids = await selection(request, action, id);
  if (ids instanceof Response) return ids;
  const base = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!base) return fail(503, "未配置 DataCenter 或地址无效");

  const download = action === "download";
  const path = id
    ? `/${id}${download ? "/download" : ""}`
    : action === "list"
      ? ""
      : `/${action}`;
  const body = read
    ? undefined
    : JSON.stringify({
        ...(!id && { session_ids: ids }),
        ...(action === "delete" && { confirmed: true }),
      });
  const timeout = download ? null : AbortSignal.timeout(60_000);
  const unknown =
    action === "delete"
      ? "删除结果未确认，请刷新采集记录"
      : "无法读取采集数据，请检查 DataCenter 连接";
  try {
    const response = await fetch(new URL(`/api/recordings${path}`, base), {
      method: request.method,
      headers: {
        Accept: download ? "application/zip" : "application/json",
        "Accept-Encoding": "identity",
        ...(body && { "Content-Type": "application/json" }),
      },
      body,
      redirect: "error",
      cache: "no-store",
      signal: timeout
        ? AbortSignal.any([request.signal, timeout])
        : request.signal,
    });
    if (!response.ok) {
      const message = await response.json().catch(() => null);
      return fail(
        response.status,
        typeof message?.detail === "string" ? message.detail : unknown,
      );
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      return fail(502, unknown);
    }
    if (download)
      return await archive(
        response,
        ids.length === 1 ? `${ids[0]}.zip` : `recordings-${ids.length}.zip`,
      );
    const result: unknown = await response.json();
    if (
      action === "list" ? !isRecordings(result) : !isDeleteResult(result, ids)
    )
      return fail(502, unknown);
    return Response.json(result, { headers });
  } catch {
    if (request.signal.aborted) return fail(499, "请求已取消");
    return fail(timeout?.aborted ? 504 : 502, unknown);
  }
}
