import type { RecordingInfo, RecordingStatus } from "@/lib/recordings";

export type DisplayRow = RecordingInfo & {
  start: string;
  download: boolean;
  remove: boolean;
};

export const statusLabels: Record<RecordingStatus, string> = {
  complete: "已完成",
  incomplete: "未完成",
  abnormal: "异常",
  recording: "采集中",
  saving: "保存中",
};

export function bytes(size: number) {
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    unit++;
    size /= 1024;
  }
  return `${Number(size.toFixed(2))} ${units[unit]}`;
}

export function duration(seconds: number | null) {
  if (seconds === null) return "—";
  if (seconds < 60) return `${Number(seconds.toFixed(2))} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} 分 ${Math.floor(seconds % 60)} 秒`;
}

export function totalSize(rows: RecordingInfo[]) {
  return bytes(rows.reduce((sum, row) => sum + row.size_bytes, 0));
}

// 原生附件由浏览器接收，只有初始空页或下载出错时才会加载框架文档。
export function downloadError(frame: HTMLIFrameElement): string | undefined {
  const doc = frame.contentDocument;
  if (doc?.URL === "about:blank") return;
  try {
    const response = JSON.parse(
      doc?.querySelector("pre")?.textContent ?? doc?.body?.textContent ?? "",
    );
    if (typeof response.error === "string") return response.error;
  } catch {
    // 网关或浏览器也可能返回非 JSON 错误页。
  }
  return "下载失败，请刷新后重试";
}
