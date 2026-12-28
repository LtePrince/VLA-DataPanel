import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteRecordings,
  getRecordings,
  type Recordings,
} from "@/lib/recordings";

export function useRecordings() {
  const [data, setData] = useState<Recordings>();
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [starting, setStarting] = useState<string[]>([]);
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const deletion = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (deletion.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const response = await getRecordings(controller.signal);
      if (controller.signal.aborted) return;
      setData(response);
      setReadError("");
    } catch (error) {
      if (controller.signal.aborted) return;
      setReadError(error instanceof Error ? error.message : "读取采集记录失败");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setStarting([]);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(refresh, 0);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
      deletion.current?.abort();
    };
  }, [refresh]);

  const active = data?.recordings.some(
    (row) =>
      row.downloading || row.status === "recording" || row.status === "saving",
  );
  useEffect(() => {
    if (loading || deleting || (!starting.length && (!active || readError)))
      return;
    const timer = setTimeout(refresh, starting.length ? 1000 : 3000);
    return () => clearTimeout(timer);
  }, [active, starting, loading, deleting, readError, refresh]);

  function startDownload(ids: string[]) {
    // 原生附件响应不触发 iframe 的 load。先锁定所选条目，再以服务端下载状态为准。
    request.current?.abort();
    setLoading(false);
    setStarting((pending) => [...pending, ...ids]);
    setActionError("");
    setNotice("已请求下载，请在浏览器的下载列表中查看进度。");
  }

  function downloadResponse(frame: HTMLIFrameElement) {
    const doc = frame.contentDocument;
    if (doc?.URL === "about:blank") return;
    let message = "下载失败，请刷新后重试";
    try {
      const response = JSON.parse(
        doc?.querySelector("pre")?.textContent ?? doc?.body?.textContent ?? "",
      );
      if (typeof response.error === "string") message = response.error;
    } catch {
      // 网关或浏览器也可能返回非 JSON 错误页。
    }
    setNotice("");
    setActionError(message);
    void refresh();
  }

  async function remove(ids: string[]) {
    if (deletion.current) return;
    request.current?.abort();
    const controller = new AbortController();
    deletion.current = controller;
    setDeleting(true);
    setNotice("");
    setActionError("");
    try {
      const { deleted } = await deleteRecordings(ids, controller.signal);
      const removed = new Set(deleted);
      setData(
        (previous) =>
          previous && {
            ...previous,
            recordings: previous.recordings.filter(
              (row) => !removed.has(row.session_id),
            ),
          },
      );
      setNotice(`已永久删除 ${deleted.length} 条采集记录。`);
    } catch (error) {
      if (!controller.signal.aborted)
        setActionError(error instanceof Error ? error.message : "删除失败");
    } finally {
      if (!controller.signal.aborted) {
        deletion.current = null;
        setDeleting(false);
        void refresh();
      }
    }
  }

  return {
    data,
    loading,
    deleting,
    starting,
    readError,
    actionError,
    notice,
    refresh,
    startDownload,
    downloadResponse,
    remove,
  };
}
