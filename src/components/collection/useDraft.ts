import { useSyncExternalStore } from "react";
import { sources, type Batch } from "@/lib/samples/batches";

type Draft = Omit<Batch, "id"> & { startedAt?: number; lastAt?: number };
const empty: Draft = { source: sources[0], product: "", episodes: [] };
const key = "vla.collection.draft.v1";

// 保留当前标签页的未保存批次。浏览器禁止存储时，前端路由切换仍可保留内存中的草稿。
let current: Draft | undefined;
function read() {
  if (current) return current;
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      value &&
      sources.includes(value.source) &&
      typeof value.product === "string" &&
      Array.isArray(value.episodes) &&
      (value.startedAt == null ||
        (Number.isFinite(value.startedAt) && Number.isFinite(value.lastAt))) &&
      value.episodes.every(
        (item: Batch["episodes"][number]) =>
          Number.isFinite(item?.seconds) &&
          typeof item.reason === "string" &&
          (item.verdict === "待判" || item.verdict === "不合格"),
      )
    ) {
      current = value;
    }
  } catch {
    // 无法读取或旧草稿损坏，使用空表单。
  }
  return current ?? empty;
}

function update(next: Draft) {
  current = next;
  try {
    sessionStorage.setItem(key, JSON.stringify(next));
  } catch {
    // 仅保留内存中的草稿。停止保存时单独检查批次持久化结果。
  }
  window.dispatchEvent(new Event(key));
}

function subscribe(refresh: () => void) {
  window.addEventListener(key, refresh);
  return () => window.removeEventListener(key, refresh);
}

export function useDraft() {
  const draft = useSyncExternalStore(subscribe, read, () => empty);
  return [draft, update] as const;
}
