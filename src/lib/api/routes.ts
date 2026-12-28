// 相对路径只指向本站。设备和数据服务的地址由 Next.js 服务端选择。
export type ArmSide = "left" | "right";
export const logsApi = "/api/v1/logs";
export const calibrationApi = "/api/gripper/calibration";
export const armApi = {
  initialize: (side: ArmSide) => `/api/arms/${side}/initialize`,
  mode: (side: ArmSide) => `/api/arms/${side}/mode`,
  parameters: (side: ArmSide) => `/api/arms/${side}/parameters`,
  joints: (side: ArmSide) => `/api/arms/${side}/joints`,
} as const;

export const collectorApi = {
  state: "/api/v1/collector/state",
  home: "/api/v1/collector/home",
  camera: (camera: "wrist" | "wrist-full" | "gemini" | "depth") =>
    `/api/v1/collector/cameras/${camera}`,
  snapshot: (camera: "wrist" | "gemini" | "depth") =>
    `/api/v1/collector/cameras/${camera}/snapshot`,
  action: (action: import("@/lib/collector").CollectorAction) =>
    `/api/v1/collector/actions/${action}`,
} as const;

const recordings = "/api/v1/recordings";
export const recordingApi = {
  list: recordings,
  download: (id: string) => `${recordings}/${encodeURIComponent(id)}/download`,
  downloadMany: `${recordings}/download`,
  delete: (id: string) => `${recordings}/${encodeURIComponent(id)}`,
  deleteMany: `${recordings}/delete`,
} as const;

export const managerApi = {
  overview: "/api/v1/manager/overview",
  recording: (id: string) =>
    `/api/v1/manager/rec?${new URLSearchParams({ id })}`,
} as const;
