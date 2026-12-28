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

const speedPhases = {
  ...phases,
  starting: "正在准备速度校正",
  opening: "正在张开至测速起点",
  closing: "正在闭合计时",
  saved: "速度设定已保存",
  failed: "速度校正失败",
  cancelled: "速度校正已停止",
};

export type SpeedResult = {
  distance_mm: number;
  elapsed_s: number;
  measured_mm_s: number;
  old_speed: number;
  new_speed: number;
  end_load: number;
};

export type Calibration = {
  state: keyof typeof phases;
  job_id: string | null;
  servo_id: number | null;
  current: CalibrationValues | null;
  result: CalibrationValues | null;
  error: string | null;
  blocked_reason: string | null;
  kind?: "position" | "speed";
  speed?: number | null;
  target_close_s?: number;
  speed_blocked_reason?: string | null;
  speed_result?: SpeedResult | null;
};

export type CalibrationStart = "start" | "speed";
export type CalibrationAction =
  CalibrationStart | "cancel" | "save" | "discard";

export function phaseText(data: Calibration) {
  return (data.kind === "speed" ? speedPhases : phases)[data.state];
}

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

function validSpeedFields(v: Record<string, unknown>) {
  // 旧版只支持位置标定，整组速度字段均缺省。
  if (v.kind === undefined)
    return (
      v.speed === undefined &&
      v.target_close_s === undefined &&
      v.speed_blocked_reason === undefined &&
      v.speed_result === undefined
    );
  // 上一版仅返回目标速度，仍可查看标定和已有测量，但不能启动耗时校正。
  if (
    (v.kind !== "position" && v.kind !== "speed") ||
    (v.speed !== null && !Number.isInteger(v.speed)) ||
    (v.target_close_s !== undefined &&
      (typeof v.target_close_s !== "number" ||
        !Number.isFinite(v.target_close_s) ||
        v.target_close_s <= 0)) ||
    (v.speed_blocked_reason !== null &&
      typeof v.speed_blocked_reason !== "string")
  )
    return false;
  if (v.kind === "speed" && v.state === "ready") return false;
  const result = v.speed_result;
  if (v.kind !== "speed" || v.state !== "saved") return result === null;
  return (
    object(result) &&
    Number.isFinite(result.distance_mm) &&
    Number.isFinite(result.elapsed_s) &&
    Number.isFinite(result.measured_mm_s) &&
    Number.isInteger(result.old_speed) &&
    Number.isInteger(result.new_speed) &&
    Number.isFinite(result.end_load)
  );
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
    validSpeedFields(v) &&
    (v.error === null || typeof v.error === "string") &&
    (v.blocked_reason === null || typeof v.blocked_reason === "string")
  );
}

export function validCalibrationCommand(action: string, body: unknown) {
  if (!object(body) || Object.keys(body).length !== 1) return false;
  if (action === "start" || action === "speed") return body.confirmed === true;
  return (
    (action === "cancel" || action === "save" || action === "discard") &&
    jobId(body.job_id)
  );
}
