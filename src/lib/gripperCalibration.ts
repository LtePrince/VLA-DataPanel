export type CalibrationValues = {
  closed_count: number;
  open_count: number;
  grip_count: number;
  offset_raw: number;
  open_mm: number;
  target_open_mm?: number;
  target_open_count?: number;
};

export const phases = {
  idle: "空闲",
  starting: "正在检查夹爪",
  closing: "正在寻找全闭点",
  opening: "正在寻找全开点",
  ready: "待保存",
  saved: "已保存",
  failed: "标定失败",
  cancelled: "已停止",
} as const;

export type Calibration = {
  state: keyof typeof phases;
  job_id: string | null;
  servo_id: number | null;
  current: CalibrationValues | null;
  result: CalibrationValues | null;
  error: string | null;
  blocked_reason: string | null;
};

export type CalibrationAction = "start" | "cancel" | "save" | "discard";

export function running(state?: Calibration["state"]) {
  return state === "starting" || state === "closing" || state === "opening";
}

function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function values(v: unknown): v is CalibrationValues {
  return (
    object(v) &&
    Number.isInteger(v.closed_count) &&
    Number.isInteger(v.open_count) &&
    Number.isInteger(v.grip_count) &&
    Number.isInteger(v.offset_raw) &&
    Number.isFinite(v.open_mm) &&
    ((v.target_open_mm === undefined && v.target_open_count === undefined) ||
      (Number.isFinite(v.target_open_mm) &&
        Number.isInteger(v.target_open_count)))
  );
}

function jobId(v: unknown) {
  return typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
}

export function isCalibration(v: unknown): v is Calibration {
  if (
    !object(v) ||
    typeof v.state !== "string" ||
    !Object.hasOwn(phases, v.state)
  )
    return false;
  const needsJob =
    running(v.state as Calibration["state"]) || v.state === "ready";
  return (
    (jobId(v.job_id) || (!needsJob && v.job_id === null)) &&
    (v.servo_id === null || Number.isInteger(v.servo_id)) &&
    (v.current === null || values(v.current)) &&
    (v.state === "ready" ? values(v.result) : v.result === null) &&
    (v.error === null || typeof v.error === "string") &&
    (v.blocked_reason === null || typeof v.blocked_reason === "string")
  );
}

export function validCalibrationCommand(action: string, body: unknown) {
  if (!object(body) || Object.keys(body).length !== 1) return false;
  if (action === "start") return body.confirmed === true;
  return (
    (action === "cancel" || action === "save" || action === "discard") &&
    jobId(body.job_id)
  );
}
