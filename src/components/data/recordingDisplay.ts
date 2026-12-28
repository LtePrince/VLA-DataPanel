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
