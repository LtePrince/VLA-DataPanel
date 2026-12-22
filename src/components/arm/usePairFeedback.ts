import { useEffect, useReducer, useState } from "react";
import { readArm } from "./useArmFeedback";
import type { ArmPair } from "./control";
import type { ArmSide } from "@/lib/api/routes";

// 两侧同轮采样，超时立即撤销上轮许可。
export function usePairFeedback(enabled: boolean) {
  const [pair, setPair] = useState<ArmPair>();
  const [revision, reload] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    async function poll(signal: AbortSignal) {
      const timeout = AbortSignal.timeout(800);
      const request = AbortSignal.any([signal, timeout]);
      const read = (side: ArmSide) =>
        readArm(side, request).catch(() => ({
          side,
          error: "反馈不可用",
        }));
      const [left, right] = await Promise.all([read("left"), read("right")]);
      if (signal.aborted) return;
      setPair({ left, right });
      timer = setTimeout(() => poll(signal), 400);
    }
    function stop() {
      clearTimeout(timer);
      controller?.abort();
    }
    function update() {
      stop();
      setPair(undefined);
      if (!document.hidden) {
        controller = new AbortController();
        void poll(controller.signal);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled, revision]);
  function refresh() {
    setPair(undefined);
    reload();
  }
  return { pair: enabled ? pair : undefined, refresh };
}
