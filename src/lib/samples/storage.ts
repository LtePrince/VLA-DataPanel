"use client";

import { useMemo, useSyncExternalStore } from "react";
import { batches, sources, verdicts, type Batch } from "./batches";

const key = "vla.demo.batches.v1";
const event = "vla-batches-changed";

function subscribe(notify: () => void) {
  window.addEventListener(event, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(event, notify);
    window.removeEventListener("storage", notify);
  };
}

function read() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function restore(raw: string | null): Batch[] {
  if (!raw) return batches;
  try {
    const saved: Batch[] = JSON.parse(raw);
    if (
      Array.isArray(saved) &&
      saved.every(
        (batch) =>
          typeof batch.id === "string" &&
          typeof batch.product === "string" &&
          sources.includes(batch.source) &&
          Array.isArray(batch.episodes) &&
          batch.episodes.every(
            (item) =>
              Number.isFinite(item.seconds) &&
              verdicts.includes(item.verdict) &&
              typeof item.reason === "string",
          ),
      )
    )
      return saved;
  } catch {
    /* 浏览器中的样例已损坏时退回预设批次。 */
  }
  return batches;
}

export function useBatches() {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(() => restore(raw), [raw]);
}

export function saveBatch(batch: Batch) {
  try {
    const current = restore(read());
    const updated = current.some((item) => item.id === batch.id)
      ? current.map((item) => (item.id === batch.id ? batch : item))
      : [batch, ...current];
    localStorage.setItem(key, JSON.stringify(updated));
    window.dispatchEvent(new Event(event));
    return true;
  } catch {
    return false;
  }
}
