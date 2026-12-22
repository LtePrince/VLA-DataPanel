import { useContext, useEffect, useReducer, useState } from "react";
import { armApi, type ArmSide } from "@/lib/api/routes";
import { LiveArmContext } from "./LiveArmContext";

export type MotorFlags = {
  voltage_low: boolean;
  motor_overheat: boolean;
  overcurrent: boolean;
  driver_overheat: boolean;
  collision: boolean;
  driver_error: boolean;
  stall: boolean;
};

export type Joint = {
  index: number;
  position_rad: number;
  velocity_rad_s: number | null;
  torque_nm: number | null;
  enabled: boolean | null;
  bus_voltage_v?: number | null;
  driver_temp_c?: number | null;
  motor_temp_c?: number | null;
  bus_current_ma?: number | null;
  motor_current_ma?: number | null;
  flags?: MotorFlags | null;
};

export type ArmFeedback = {
  side: ArmSide;
  channel: string;
  timestamp: number;
  age_ms: number;
  position_m?: number[] | null;
  orientation_rad?: number[] | null;
  control_mode: string | null;
  mode_feedback: string | null;
  arm_status: string | null;
  motion_status: string | null;
  teach_status: string | null;
  error_code: number | null;
  lock_held: boolean | null;
  lock_pid: number | null;
  joints: Joint[];
};

type Reading = { side: ArmSide; feedback?: ArmFeedback; error?: string };

function valid(data: ArmFeedback, side: ArmSide) {
  return (
    data?.side === side &&
    typeof data.channel === "string" &&
    Number.isFinite(data.timestamp) &&
    Number.isFinite(data.age_ms) &&
    data.age_ms >= 0 &&
    [
      data.control_mode,
      data.mode_feedback,
      data.arm_status,
      data.motion_status,
      data.teach_status,
    ].every((v) => v === null || typeof v === "string") &&
    [data.error_code, data.lock_pid].every(
      (v) => v === null || Number.isInteger(v),
    ) &&
    (data.lock_held === null || typeof data.lock_held === "boolean") &&
    Array.isArray(data.joints) &&
    data.joints.length === 7 &&
    data.joints.every(
      (j, i) =>
        j?.index === i + 1 &&
        Number.isFinite(j.position_rad) &&
        (j.velocity_rad_s === null || Number.isFinite(j.velocity_rad_s)) &&
        (j.torque_nm === null || Number.isFinite(j.torque_nm)) &&
        (j.enabled === null || typeof j.enabled === "boolean"),
    )
  );
}

async function read(side: ArmSide, signal: AbortSignal): Promise<Reading> {
  const response = await fetch(armApi.joints(side), {
    signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) {
    const message = data?.detail ?? data?.error;
    return {
      side,
      error: typeof message === "string" ? message : "关节反馈不可用",
    };
  }
  if (!valid(data, side))
    return { side, error: "关节反馈不完整或与所选机械臂不符" };
  // 旧版服务无位姿字段。位姿不齐时保留关节反馈，整组位姿留空。
  if (
    ![data.position_m, data.orientation_rad].every(
      (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite),
    )
  ) {
    data.position_m = data.orientation_rad = null;
  }
  return { side, feedback: data };
}

export function useArmFeedback() {
  const live = useContext(LiveArmContext);
  const [reading, setReading] = useState<Reading>({ side: "left" });
  const { side } = reading;
  // 手动刷新沿用同一条轮询链。清除未完成的旧请求和计时器再立即读取。
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!live) return;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;

    async function poll(signal: AbortSignal) {
      const next = await read(side, signal).catch(() => ({
        side,
        error: "关节反馈请求失败或超时",
      }));
      if (signal.aborted) return;
      setReading((current) => (current.side === side ? next : current));
      // 上一个请求结束后再安排下一个，慢连接也不会产生排队或乱序。
      timer = setTimeout(() => poll(signal), next.error ? 1000 : 250);
    }

    function stop() {
      clearTimeout(timer);
      controller?.abort();
    }

    function update() {
      stop();
      if (document.hidden) {
        setReading({ side });
        return;
      }
      controller = new AbortController();
      void poll(controller.signal);
    }

    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      stop();
    };
  }, [live, side, revision]);

  function select(next: ArmSide) {
    if (side !== next) setReading({ side: next });
  }
  return { live, ...reading, select, refresh };
}
