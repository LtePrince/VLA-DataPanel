import { useState } from "react";
import { armApi, type ArmSide } from "@/lib/api/routes";

type JointLimits = {
  index: number;
  max_angle_deg: number | null;
  min_angle_deg: number | null;
  max_velocity_rad_s: number | null;
  max_acceleration_rad_s2: number | null;
  collision_level: number | null;
};

export type MotorParameters = {
  joints: JointLimits[];
  flange: {
    linear_velocity_m_s: number | null;
    angular_velocity_rad_s: number | null;
    linear_acceleration_m_s2: number | null;
    angular_acceleration_rad_s2: number | null;
  };
};

type Snapshot = MotorParameters & {
  side: ArmSide;
  channel: string;
  timestamp: number;
};

type State = {
  snapshot?: Snapshot;
  pending?: boolean;
  error?: string;
};

function valid(data: Snapshot, side: ArmSide) {
  return (
    data?.side === side &&
    data.channel === `can_nero_${side}` &&
    Number.isFinite(data.timestamp) &&
    data.timestamp > 0 &&
    Array.isArray(data.joints) &&
    data.joints.length === 7 &&
    data.joints.every(
      (j, i) =>
        j?.index === i + 1 &&
        [
          j.max_angle_deg,
          j.min_angle_deg,
          j.max_velocity_rad_s,
          j.max_acceleration_rad_s2,
          j.collision_level,
        ].every((v) => v === null || Number.isFinite(v)),
    ) &&
    data.flange &&
    [
      data.flange.linear_velocity_m_s,
      data.flange.angular_velocity_rad_s,
      data.flange.linear_acceleration_m_s2,
      data.flange.angular_acceleration_rad_s2,
    ].every((v) => v === null || Number.isFinite(v))
  );
}

async function readParameters(side: ArmSide): Promise<State> {
  const response = await fetch(armApi.parameters(side), {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(2500),
  });
  const data = await response.json();
  if (!response.ok) {
    const message = data?.detail ?? data?.error;
    return { error: typeof message === "string" ? message : "电机参数不可用" };
  }
  if (!valid(data, side))
    return { error: "电机参数格式错误或与所选机械臂不符" };
  return { snapshot: data };
}

// 仅由刷新按钮调用。切臂时允许上一次请求完成，结果始终归属发起请求的那只臂。
export function useMotorParameters(side: ArmSide) {
  const [arms, setArms] = useState<Record<ArmSide, State>>({
    left: {},
    right: {},
  });
  const current = arms[side];

  async function refresh() {
    if (current.pending) return;
    setArms((prev) => ({
      ...prev,
      [side]: { snapshot: prev[side].snapshot, pending: true },
    }));
    const result = await readParameters(side).catch(() => ({
      error: "电机参数请求失败或超时",
    }));
    setArms((prev) => ({
      ...prev,
      [side]: { snapshot: prev[side].snapshot, ...result },
    }));
  }

  return { ...current, refresh };
}
