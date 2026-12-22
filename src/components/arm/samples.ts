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
export function asAngle(value: number, radians: boolean) {
  return radians ? ((value * Math.PI) / 180).toFixed(3) : value.toFixed(2);
}
export function asLength(value: number, metres: boolean) {
  return metres ? (value / 1000).toFixed(4) : value.toFixed(1);
}
