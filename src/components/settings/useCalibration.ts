import { useContext, useEffect, useRef, useState } from "react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { calibrationApi } from "@/lib/api/routes";
import {
  type Calibration,
  type CalibrationAction,
  isCalibration,
  running,
} from "@/lib/gripperCalibration";

export function useCalibration() {
  const live = useContext(LiveArmContext);
  const [data, setData] = useState<Calibration>();
  const [readError, setReadError] = useState("");
  const [commandError, setCommandError] = useState("");
  const [pending, setPending] = useState<CalibrationAction>();
  const [stopping, setStopping] = useState<string | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (!live || pending) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let delay = 2000;
      try {
        const response = await fetch(calibrationApi, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(3000),
          ]),
        });
        const reply = await response.json();
        if (controller.signal.aborted || sending.current) return;
        if (!response.ok || !isCalibration(reply)) {
          const reason = reply?.detail ?? reply?.error;
          setReadError(
            typeof reason === "string" && reason ? reason : "标定状态不完整",
          );
        } else {
          setData(reply);
          setReadError("");
          delay = running(reply.state) ? 600 : 4000;
        }
      } catch {
        if (!controller.signal.aborted && !sending.current)
          setReadError("无法读取标定状态，正在重新连接");
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, delay);
    }
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [live, pending]);

  async function submit(action: CalibrationAction) {
    if (!data || !live || sending.current) return;
    const body =
      action === "start" || action === "speed"
        ? { confirmed: true }
        : { job_id: data.job_id };
    sending.current = true;
    setPending(action);
    setCommandError("");
    try {
      const response = await fetch(`${calibrationApi}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6500),
      });
      const reply = await response.json();
      if (!response.ok && typeof reply?.error === "string") {
        setCommandError(reply.error);
        setReadError("正在重新查询标定状态");
      } else if (response.ok && isCalibration(reply)) {
        setData(reply);
        setReadError("");
        if (action === "cancel") setStopping(data.job_id);
      } else {
        throw new Error();
      }
    } catch {
      setCommandError("操作结果未确认，请核对最新标定状态");
      setReadError("正在重新查询标定状态");
    } finally {
      // 命令只发一次。响应丢失时也只恢复 GET 轮询。
      sending.current = false;
      setPending(undefined);
    }
  }

  return {
    live,
    data,
    pending,
    submit,
    readError,
    commandError,
    stopRequested: stopping !== null && stopping === data?.job_id,
  };
}
