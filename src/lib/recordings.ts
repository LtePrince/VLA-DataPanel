import { recordingApi } from "@/lib/api/routes";

const statuses = [
  "complete",
  "incomplete",
  "recording",
  "saving",
  "abnormal",
] as const;

export type RecordingStatus = (typeof statuses)[number];

export type RecordingInfo = {
  session_id: string;
  started_ns: number | null;
  ended_ns: number | null;
  duration_s: number | null;
  samples: number | null;
  size_bytes: number;
  status: RecordingStatus;
  error: string | null;
  downloading: boolean;
  can_download: boolean;
  can_delete: boolean;
};

export type Recordings = {
  recordings: RecordingInfo[];
  disk: { total_bytes: number; used_bytes: number; free_bytes: number };
};

export function isSessionId(id: unknown): id is string {
  return typeof id === "string" && /^\d{8}T\d{6}Z-[a-f0-9]{10}$/.test(id);
}

export function isSelection(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.every(isSessionId) &&
    new Set(ids).size === ids.length
  );
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Unix 纳秒超出 JS 安全整数范围。页面只将时间用于展示，操作始终使用会话 ID。
function count(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function recording(value: unknown): value is RecordingInfo {
  return (
    object(value) &&
    isSessionId(value.session_id) &&
    [value.started_ns, value.ended_ns, value.samples].every(
      (n) => n === null || count(n),
    ) &&
    (value.duration_s === null ||
      (typeof value.duration_s === "number" &&
        Number.isFinite(value.duration_s) &&
        value.duration_s >= 0)) &&
    count(value.size_bytes) &&
    statuses.some((status) => value.status === status) &&
    (value.error === null || typeof value.error === "string") &&
    [value.downloading, value.can_download, value.can_delete].every(
      (flag) => typeof flag === "boolean",
    )
  );
}

export function isRecordings(value: unknown): value is Recordings {
  if (!object(value) || !object(value.disk) || !Array.isArray(value.recordings))
    return false;
  const { disk, recordings } = value;
  return (
    [disk.total_bytes, disk.used_bytes, disk.free_bytes].every(count) &&
    recordings.every(recording) &&
    new Set(recordings.map((row) => row.session_id)).size === recordings.length
  );
}

export function isDeleteResult(
  value: unknown,
  ids: string[],
): value is { deleted: string[] } {
  if (!object(value) || !isSelection(value.deleted)) return false;
  const expected = new Set(ids);
  return (
    value.deleted.length === expected.size &&
    value.deleted.every((id) => expected.has(id))
  );
}

async function requestJson(url: string, init: RequestInit, fallback: string) {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
    redirect: "error",
  }).catch((error) => {
    if (init.signal?.aborted) throw error;
    throw new Error(fallback);
  });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      object(value) && typeof value.error === "string" ? value.error : fallback,
    );
  return value;
}

export async function getRecordings(signal?: AbortSignal): Promise<Recordings> {
  const value = await requestJson(
    recordingApi.list,
    { signal },
    "无法读取采集记录，请检查 DataCenter 连接",
  );
  if (!isRecordings(value)) throw new Error("采集记录或磁盘信息不完整");
  return value;
}

/** 仅在用户确认后调用一次。回执缺失时刷新列表核实，避免重复删除。 */
export async function deleteRecordings(ids: string[], signal?: AbortSignal) {
  if (!isSelection(ids)) throw new Error("请选择有效的采集记录");
  const single = ids.length === 1;
  const unknown = "删除结果未确认，请刷新采集记录";
  const value = await requestJson(
    single ? recordingApi.delete(ids[0]) : recordingApi.deleteMany,
    {
      method: single ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        single ? { confirmed: true } : { session_ids: ids, confirmed: true },
      ),
      signal,
    },
    unknown,
  );
  if (!isDeleteResult(value, ids)) throw new Error(unknown);
  return value;
}
