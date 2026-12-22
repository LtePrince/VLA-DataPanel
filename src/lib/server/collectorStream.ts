import "server-only";
import { MIMEType } from "node:util";
import { backendOrigin } from "@/lib/server/query";

// 只允许 DataCenter 相机工厂提供的三个固定视角。
const paths = new Map([
  ["wrist", "/api/collection/cameras/wrist"],
  ["gemini", "/api/collection/cameras/gemini"],
  ["depth", "/api/collection/cameras/depth"],
]);
const jpegEnd = Buffer.from([0xff, 0xd9]);

const headers = {
  "Cache-Control": "no-store, no-transform",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
};

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

function isMjpeg(type: string) {
  try {
    const mime = new MIMEType(type);
    const boundary = mime.params.get("boundary");
    return (
      mime.essence === "multipart/x-mixed-replace" &&
      boundary &&
      /^[a-zA-Z0-9'()+_,./:=? -]{1,70}$/.test(boundary) &&
      !boundary.endsWith(" ")
    );
  } catch {
    return false;
  }
}

export async function collectorStream(request: Request, camera: string) {
  // Next.js 自动让 HEAD 进入 GET，探活请求不应占用视频通道。
  if (request.method !== "GET")
    return new Response(null, {
      status: 405,
      headers: { ...headers, Allow: "GET" },
    });
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (
    (origin !== null && origin !== `${url.protocol}//${host}`) ||
    (site && site !== "same-origin" && site !== "none")
  )
    return fail(403, "仅接受同源请求");
  const path = paths.get(camera);
  if (!path || url.search) return fail(400, "无效的相机或预览参数");
  const base = backendOrigin(process.env.DATACENTER_BACKEND_URL);
  if (!base) return fail(503, "采集服务地址未配置或无效");

  const upstream = new AbortController();
  const signal = AbortSignal.any([request.signal, upstream.signal]);
  const timeout = setTimeout(() => upstream.abort(), 7_000);
  // 只有 JPEG 结束标记才重置等待时间，防止只发心跳、不出画面的连接占住预览。
  // 标记可能横跨两段数据，无需缓存或重组整帧。
  let trailingFF = false;
  function noteFrame(chunk: Uint8Array) {
    const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    if ((trailingFF && bytes[0] === 0xd9) || bytes.includes(jpegEnd))
      timeout.refresh();
    trailingFF = bytes.at(-1) === 0xff;
  }
  const stop = () => {
    clearTimeout(timeout);
    upstream.abort();
  };

  try {
    const response = await fetch(new URL(path, base), {
      headers: { Accept: "multipart/x-mixed-replace" },
      cache: "no-store",
      redirect: "error",
      signal,
    });
    const type = response.headers.get("content-type") ?? "";
    if (response.status !== 200 || !response.body || !isMjpeg(type)) {
      stop();
      if (response.status === 409) return fail(409, "当前相机预览不可用");
      if (response.status === 404) return fail(404, "采集服务未开启预览");
      return fail(502, "相机未返回有效的 MJPEG 视频流");
    }

    const reader = response.body.getReader();
    // 等到第一段数据再向浏览器发送 200，空流或首帧超时可明确返回错误。
    const first = await reader.read();
    if (first.done) {
      stop();
      return fail(502, "相机未返回画面");
    }
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        noteFrame(first.value);
        controller.enqueue(first.value);
      },
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (!chunk.done) {
            noteFrame(chunk.value);
            controller.enqueue(chunk.value);
            return;
          }
        } catch {
          // 开始转发后不能再发 JSON 错误。结束当前流，交给页面重新连接。
        }
        stop();
        controller.close();
      },
      cancel: stop,
    });
    return new Response(stream, {
      headers: { ...headers, "Content-Type": type, "X-Accel-Buffering": "no" },
    });
  } catch {
    const timedOut = upstream.signal.aborted;
    stop();
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (timedOut) return fail(504, "等待相机画面超时");
    return fail(502, "无法连接相机预览");
  }
}
