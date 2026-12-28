import { isSessionId, type RecordingInfo } from "@/lib/recordings";

export const replayLabels = {
  idle: "空闲",
  starting: "准备中 · 张开夹爪并移至首帧",
  running: "回放中",
  stopping: "正在停止",
  stopped: "回放已停止",
  completed: "回放已完成",
  failed: "回放失败",
};

export type Replay = {
  state: keyof typeof replayLabels;
  session_id: string | null;
  job_id: string | null;
  sent: number;
  total: number;
  error: string | null;
};

export function replayActive(data?: Replay) {
  return (
    data?.state === "starting" ||
    data?.state === "running" ||
    data?.state === "stopping"
  );
}

export function replayRestriction(record: RecordingInfo) {
  if (record.status !== "complete" || !record.samples)
    return "需要已完成且包含采样的记录";
  if (record.config?.target_hz !== 50 || record.config.units?.joints !== "rad")
    return "仅支持 50 Hz、关节单位为 rad 的记录";
}

function isJob(id: unknown) {
  return typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
}

export function isReplay(value: unknown): value is Replay {
  if (!value || typeof value !== "object") return false;
  const { state, session_id, job_id, sent, total, error } =
    value as Partial<Replay>;
  return (
    typeof state === "string" &&
    Object.hasOwn(replayLabels, state) &&
    (state === "idle"
      ? session_id === null && job_id === null
      : isSessionId(session_id) && isJob(job_id)) &&
    typeof sent === "number" &&
    Number.isSafeInteger(sent) &&
    sent >= 0 &&
    typeof total === "number" &&
    Number.isSafeInteger(total) &&
    total >= sent &&
    (error === null || typeof error === "string")
  );
}

export function validReplayRequest(
  action: string,
  body: unknown,
): body is { confirmed: true; session_id: string } | { job_id: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (action === "start")
    return (
      Object.keys(body).length === 2 &&
      "confirmed" in body &&
      body.confirmed === true &&
      "session_id" in body &&
      isSessionId(body.session_id)
    );
  return (
    action === "stop" &&
    Object.keys(body).length === 1 &&
    "job_id" in body &&
    isJob(body.job_id)
  );
}
