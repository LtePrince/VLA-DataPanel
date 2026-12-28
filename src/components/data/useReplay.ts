import { createContext, useContext, useEffect, useRef, useState } from "react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { replayApi } from "@/lib/api/routes";
import { isReplay, replayActive, type Replay } from "@/lib/replay";

type Action = "start" | "stop";

// 列表和详情只关心哪条记录被占用，不随每一轮回放进度重新渲染。
export const ReplayingSession = createContext<string | null>(null);

export function useReplay(inData: boolean) {
  const live = useContext(LiveArmContext);
  const [data, setData] = useState<Replay>();
  const [fromCollector, showCollectorReplay] = useState(false);
  // 只展示本次看到的任务，启动失败时不能把上一次回放的结果当成回执。
  const [observedJob, setObservedJob] = useState<string | null>(null);
  const [pending, setPending] = useState<Action>();
  const [readError, setReadError] = useState("");
  const [commandError, setCommandError] = useState("");
  const sending = useRef(false);
  const active = replayActive(data);
  const watch =
    live &&
    (inData || fromCollector || active || !!(commandError && readError));

  function receive(next: Replay) {
    setData(next);
    setReadError("");
    if (replayActive(next)) setObservedJob(next.job_id);
  }

  useEffect(() => {
    if (!watch || pending) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let delay = 1000;
      try {
        const response = await fetch(replayApi, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(3000),
          ]),
        });
        const result: unknown = await response.json();
        if (controller.signal.aborted || sending.current) return;
        if (!response.ok || !isReplay(result)) throw new Error();
        receive(result);
        delay = replayActive(result) ? 300 : 3000;
      } catch {
        if (!controller.signal.aborted && !sending.current)
          setReadError("左臂回放状态未知，正在重连");
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, delay);
    }
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [watch, pending]);

  async function submit(action: Action, id: string) {
    if (!live || !data || sending.current) return;
    if (
      action === "start"
        ? active || readError
        : !active || id !== data.job_id || data.state === "stopping"
    )
      return;
    const body =
      action === "start" ? { session_id: id, confirmed: true } : { job_id: id };
    sending.current = true;
    setPending(action);
    if (action === "start") setObservedJob(null);
    setCommandError("");
    let failure = "回放指令结果未确认，请核对现场状态";
    try {
      const response = await fetch(`${replayApi}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(6500),
      });
      const result = await response.json();
      if (!response.ok && typeof result?.error === "string" && result.error)
        failure = result.error;
      if (
        !response.ok ||
        !isReplay(result) ||
        (action === "start" ? id !== result.session_id : id !== result.job_id)
      )
        throw new Error(failure);
      receive(result);
      setObservedJob(result.job_id);
    } catch {
      // 即使响应丢失也只重新读取状态，绝不重发运动命令。
      setCommandError(failure);
      setReadError("正在核对回放状态");
    } finally {
      sending.current = false;
      setPending(undefined);
    }
  }

  function dismiss() {
    setObservedJob(null);
    setCommandError("");
  }

  return {
    data,
    active,
    pending,
    readError,
    commandError,
    submit,
    observedJob,
    dismiss,
    fromCollector,
    showCollectorReplay,
  };
}
