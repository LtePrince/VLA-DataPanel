import type { MotorParameters } from "./useMotorParameters";
import type { ArmFeedback } from "./useArmFeedback";

// 本地样例。协作锁归属与控制器反馈来自不同来源，互不推导。
const common = {
  controlMode: "CAN_CTRL",
  armStatus: "正常",
  enabled: [true, true, true, true, true, true, true],
  teaching: "关闭",
  errorCode: "0x0000",
  feedbackHz: 200,
  txDrops: 0,
};
export const samples = [
  {
    ...common,
    name: "NERO-01",
    side: "左臂",
    firmware: "1.12",
    lock: { who: "VLA-DataCenter NERO", pid: 8421, host: "arm-station" },
    modeFeedback: "MOVE_MIT",
    motionStatus: "已到位",
    ageMs: 4,
    channel: "can_nero_left",
    opening: 42.6,
    positions: [326.8, -125.4, 468.2],
    rotations: [178.35, -2.64, 89.72],
    joints: {
      角度: [32.46, -58.21, 85.73, 112.06, -36.58, 44.12, -92.35],
      速度: [0.01, -0.03, 0.02, 0, -0.01, 0.02, 0],
      力矩: [1.35, 5.62, -2.85, -4.21, 0.81, 2.33, 0.64],
    },
  },
  {
    ...common,
    name: "NERO-02",
    side: "右臂",
    firmware: "1.11",
    lock: null,
    modeFeedback: "MOVE_J",
    motionStatus: "已到位",
    ageMs: 7,
    channel: "can_nero_right",
    opening: 28.5,
    positions: [380.6, 95.2, 323.7],
    rotations: [155.62, 1.54, -96.7],
    joints: {
      角度: [-45.61, -83.52, 24.6, 72.15, -15.96, 29.71, 82.62],
      速度: [0, 0, 0, 0, 0, 0, 0],
      力矩: [4.02, 1.33, -2.31, -5.25, 0.63, 1.2, -0.34],
    },
  },
];

export type ArmSample = (typeof samples)[number];
export type Readings = Omit<ArmFeedback, "timestamp" | "side" | "channel">;

export function sampleReadings(arm: ArmSample): Readings {
  return {
    joints: arm.joints.角度.map((angle, i) => ({
      index: i + 1,
      position_rad: (angle * Math.PI) / 180,
      velocity_rad_s: (arm.joints.速度[i] * Math.PI) / 180,
      torque_nm: arm.joints.力矩[i],
      enabled: arm.enabled[i],
      bus_voltage_v: [23.9, 23.8, 23.8, 23.7, 23.6, 23.8, 23.6][i],
      driver_temp_c: [43, 44, 41, 42, 41, 40, 37][i],
      motor_temp_c: [35, 38, 35, 35, 35, 34, 34][i],
      motor_current_ma: [276, -1902, -38, -211, -63, -83, -192][i],
      flags: {
        voltage_low: false,
        motor_overheat: false,
        overcurrent: false,
        driver_overheat: false,
        collision: false,
        driver_error: false,
        stall: false,
      },
    })),
    position_m: arm.positions.map((mm) => mm / 1000),
    orientation_rad: arm.rotations.map((deg) => (deg * Math.PI) / 180),
    age_ms: arm.ageMs,
    arm_status: arm.armStatus,
    control_mode: arm.controlMode,
    mode_feedback: arm.modeFeedback,
    motion_status: arm.motionStatus,
    teach_status: arm.teaching,
    error_code: parseInt(arm.errorCode, 16),
    lock_held: !!arm.lock,
    lock_pid: arm.lock?.pid ?? null,
  };
}
export function asLength(value: number, metres: boolean) {
  return metres ? (value / 1000).toFixed(4) : value.toFixed(1);
}

// 电机参数样例仅用于未接入 DataCenter 的演示模式。
export const sampleParameters: MotorParameters = {
  joints: [155, 100, 158, 123, 158, 55, 90].map((max, i) => ({
    index: i + 1,
    max_angle_deg: max,
    min_angle_deg: [-155, -100, -158, -58, -158, -42, -90][i],
    max_velocity_rad_s: i < 4 ? 3.14 : 3.92,
    max_acceleration_rad_s2: 5,
    collision_level: 1,
  })),
  flange: {
    linear_velocity_m_s: 1,
    angular_velocity_rad_s: 0.6,
    linear_acceleration_m_s2: 1.5,
    angular_acceleration_rad_s2: 4,
  },
};
