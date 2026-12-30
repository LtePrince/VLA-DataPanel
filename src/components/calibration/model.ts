export const root = "/api/calibration/";
export const order = ["P1", "P3", "P2", "P4", "P5", "P6"] as const;
export type Pose = (typeof order)[number];
export const names: Record<Pose, string> = {
  P1: "左侧",
  P3: "右侧",
  P2: "中间",
  P4: "手动位 4",
  P5: "手动位 5",
  P6: "手动位 6",
};
export const labels = {
  completed: "已完成",
  running: "进行中",
  failed: "异常结束",
  stopped: "已停止",
};
export const phases = {
  checking: "启动检查",
  closing: "自动闭爪",
  moving: "移动中",
  settling: "稳定中",
  capturing: "拍照保存",
  homing: "回 HOME",
  opening: "自动张爪",
};
export type Point = {
  pose: Pose;
  target: number[];
  actual: number[];
  delta: number[];
  error_deg: number;
  span_deg: number;
  offset_ms: number;
  valid_depth: number;
  stable_s: number;
  wrist: { received_ns: string };
  color: { received_ns: string };
};
export type Job = {
  id: string;
  kind: "auto" | "home";
  status: keyof typeof labels;
  started: string;
  ended?: string;
  phase: keyof typeof phases;
  pose: Pose | null;
  points: Point[];
  dwell: number;
  message: string;
  demo: boolean;
  remaining?: number | null;
  error_deg?: number | null;
  span_deg?: number | null;
  axis?: number | null;
  grip: string;
  actual?: number[];
  targets: Record<Pose, number[]>;
};
export type Snapshot = {
  preview_pose?: Pose | null;
  active: boolean;
  demo: boolean;
  job: Job | null;
  checks: null | {
    mode: string | null;
    at_home: boolean;
    grip: boolean;
    preview: { user_on: boolean; wrist: boolean; gemini: boolean };
    reason: string | null;
    home_reason: string | null;
    revision: string;
    home: number[];
    via: number[];
  };
  targets: Record<Pose, number[]>;
  tolerance: number;
  span: number;
};
export type Action = "home" | "auto" | "stop" | "preview_on" | "preview_off";
export const degrees = (n?: number | null) =>
  n == null ? "—" : n.toFixed(3) + "°";
export const download = (id: string) => root + "history/" + id + "/download";
export const images = (id: string, pose: Pose) =>
  root + "history/" + id + "/" + pose + "/";
export async function query<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const r = await fetch(root + path, { cache: "no-store", ...options });
  const data = await r.json();
  if (!r.ok) throw new Error(data?.detail || "标定服务异常");
  return data;
}
