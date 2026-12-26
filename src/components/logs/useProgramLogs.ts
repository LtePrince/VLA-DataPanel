import { useEffect, useRef, useState } from "react";
import { logsApi } from "@/lib/api/routes";
import type { LogPage, LogSource } from "@/lib/logs";

// 控制浏览器长期打开时的内存占用。移出窗口的记录仍可通过首尾游标重新读取。
const windowSize = 2000;

export function useProgramLogs(source: LogSource) {
  const [page, setPage] = useState<LogPage>();
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [before, setBefore] = useState("");
  const current = useRef<LogPage | undefined>(undefined);

  useEffect(() => {
    if (paused && !before) return;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;

    async function read() {
      if (document.hidden) return;
      const controller = new AbortController();
      request = controller;
      const params = new URLSearchParams({ source });
      const previous = current.current;
      const tail = previous?.entries.at(-1);
      if (before) params.set("before", before);
      else if (tail) params.set("after", tail.cursor);

      let delay = 1000;
      try {
        const response = await fetch(`${logsApi}?${params}`, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(7000),
          ]),
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (response.status === 410) setPaused(true);
          throw new Error(data.error || "读取日志失败");
        }
        const batch: LogPage = data;
        setError("");
        if (!previous || before || batch.entries.length > 0) {
          const saved = previous?.entries ?? [];
          const combined = before
            ? [...batch.entries, ...saved]
            : [...saved, ...batch.entries];
          const overflow = combined.length > windowSize;
          if (before && overflow) setPaused(true);
          const next = {
            entries: before
              ? combined.slice(0, windowSize)
              : combined.slice(-windowSize),
            hasMore:
              before || !tail ? batch.hasMore : overflow || !!previous?.hasMore,
          };
          current.current = next;
          setPage(next);
        }
        // 暂停一段时间后可能积累多页，按顺序追上最新位置。
        if (tail && !before && batch.hasMore) delay = 50;
      } catch (reason) {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "读取日志失败");
        delay = 3000;
      } finally {
        if (!controller.signal.aborted) {
          if (before) setBefore("");
          else timer = setTimeout(read, delay);
        }
      }
    }

    function stop() {
      clearTimeout(timer);
      request?.abort();
    }
    function onVisibilityChange() {
      stop();
      if (!document.hidden) void read();
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    void read();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [source, paused, before]);

  return {
    page,
    paused,
    error,
    setPaused,
    loadingEarlier: !!before,
    loadEarlier: () => setBefore(page?.entries[0]?.cursor ?? ""),
  };
}
