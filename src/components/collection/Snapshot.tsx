import { useEffect, useRef, useState } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { collectorApi } from "@/lib/api/routes";
import styles from "./Collector.module.css";

const images = {
  wrist: "腕部鱼眼全图",
  gemini: "Gemini 彩色图",
  depth: "伪彩与原始深度图",
};

export function Snapshot({
  camera,
  live,
  ready,
}: {
  camera: keyof typeof images;
  live: boolean;
  ready: boolean;
}) {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [downloaded, setDownloaded] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  async function capture() {
    if (!live || !ready || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setDownloaded(false);
    try {
      const response = await fetch(collectorApi.snapshot(camera), {
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10000),
        ]),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        setError(
          typeof detail?.error === "string" ? detail.error : "无法获取快照",
        );
        return;
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      if (!blob.size || blob.type.split(";")[0] !== "application/zip") {
        setError("快照数据包无效，请重新拍摄");
        return;
      }
      const disposition = response.headers.get("Content-Disposition");
      const name = disposition?.match(/filename="?([\w-]+\.zip)"?/i)?.[1];
      const link = document.createElement("a");
      link.download = name ?? `vla-${camera}.zip`;
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setDownloaded(true);
    } catch {
      if (!controller.signal.aborted)
        setError("快照下载失败，请检查连接后重试");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <footer className={styles.snapshot}>
      <span role={error ? "alert" : "status"}>
        {!live
          ? "演示画面不支持快照"
          : error ||
            (busy
              ? "正在打包图片和关节数据…"
              : downloaded
                ? "已开始下载快照"
                : `${images[camera]} · 双臂关节数据`)}
      </span>
      <button
        type="button"
        className={`${styles.action} ${styles.primary}`}
        disabled={!live || !ready || busy}
        aria-busy={busy}
        onClick={capture}
      >
        {busy ? (
          <LoaderCircle size={17} aria-hidden="true" />
        ) : (
          <Camera size={17} aria-hidden="true" />
        )}
        快照
      </button>
    </footer>
  );
}
