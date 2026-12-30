import { isProduct, type Product } from "./products";

export const collectorActions = [
  "start",
  "stop",
  "return_home",
  "shadow_on",
  "shadow_off",
  "preview_on",
  "preview_off",
] as const;

export type CollectorAction = (typeof collectorActions)[number];

const shadowStates = ["off", "starting", "on", "stopping", "error"] as const;
const gripperModes = ["off", "observe", "follow", "invalid"] as const;
const gripPhases = ["opening", "following", "tightening", "holding"] as const;

export type FollowerGrip = {
  width_mm: number;
  load: number;
  torque_limit: number;
  phase: (typeof gripPhases)[number];
};

type ArmControl = {
  held: boolean | null;
  pid: number | null;
  owned: boolean;
};

export type CollectorState = {
  motion_task?: string;
  session: string | null;
  product?: Product | null;
  sdk_auto_motion_mode?: boolean;
  state: string;
  text: string;
  ep: number;
  ep_saved: number;
  ep_time: number | null;
  shadow: {
    state: (typeof shadowStates)[number];
    msg: string;
    busy: boolean;
    gripper_configured?: boolean;
    gripper_mode?: (typeof gripperModes)[number];
    gripper_managed?: boolean;
    gripper_spring?: boolean;
    gripper_open_on_start?: boolean;
    follower_grip?: FollowerGrip | null;
  };
  preview: {
    enabled: boolean;
    user_on: boolean;
    wrist: boolean;
    gemini: boolean;
    error: string | null;
  };
  control: { left: ArmControl; right: ArmControl };
  error: string | null;
};

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function nullableText(value: unknown) {
  return value === null || typeof value === "string";
}

function isFollowerGrip(value: unknown): value is FollowerGrip {
  return (
    object(value) &&
    typeof value.width_mm === "number" &&
    Number.isFinite(value.width_mm) &&
    value.width_mm >= 0 &&
    typeof value.load === "number" &&
    Number.isSafeInteger(value.load) &&
    value.load >= 0 &&
    typeof value.torque_limit === "number" &&
    Number.isSafeInteger(value.torque_limit) &&
    value.torque_limit > 0 &&
    gripPhases.some((phase) => phase === value.phase)
  );
}

function isArmControl(value: unknown) {
  return (
    object(value) &&
    (value.held === null || typeof value.held === "boolean") &&
    (value.pid === null ||
      (typeof value.pid === "number" &&
        Number.isSafeInteger(value.pid) &&
        value.pid > 0)) &&
    typeof value.owned === "boolean"
  );
}

export function isCollectorState(value: unknown): value is CollectorState {
  if (!object(value)) return false;
  const { shadow, preview, control } = value;
  return (
    nullableText(value.session) &&
    (value.motion_task === undefined ||
      typeof value.motion_task === "string") &&
    (value.product == null || isProduct(value.product)) &&
    (value.sdk_auto_motion_mode === undefined ||
      typeof value.sdk_auto_motion_mode === "boolean") &&
    typeof value.state === "string" &&
    [
      "idle",
      "homing",
      "recording",
      "starting",
      "stopping",
      "replaying",
      "error",
    ].includes(value.state) &&
    typeof value.text === "string" &&
    Number.isInteger(value.ep) &&
    Number.isInteger(value.ep_saved) &&
    (value.ep_time === null || Number.isFinite(value.ep_time)) &&
    nullableText(value.error) &&
    object(shadow) &&
    shadowStates.some((state) => state === shadow.state) &&
    typeof shadow.msg === "string" &&
    typeof shadow.busy === "boolean" &&
    (shadow.gripper_mode === undefined ||
      gripperModes.some((mode) => mode === shadow.gripper_mode)) &&
    (shadow.gripper_managed === undefined ||
      typeof shadow.gripper_managed === "boolean") &&
    (shadow.gripper_spring === undefined ||
      typeof shadow.gripper_spring === "boolean") &&
    (shadow.gripper_open_on_start === undefined ||
      typeof shadow.gripper_open_on_start === "boolean") &&
    (shadow.follower_grip == null || isFollowerGrip(shadow.follower_grip)) &&
    object(preview) &&
    [preview.enabled, preview.user_on, preview.wrist, preview.gemini].every(
      (flag) => typeof flag === "boolean",
    ) &&
    nullableText(preview.error) &&
    object(control) &&
    isArmControl(control.left) &&
    isArmControl(control.right)
  );
}

export function readCollectorState(value: unknown): CollectorState | undefined {
  // 商品标签异常不能影响正在录制的会话停止。
  if (object(value) && value.product != null && !isProduct(value.product))
    value = { ...value, product: null };
  if (isCollectorState(value)) return value;
  // 单项遥测异常时隐藏读数，保留其余状态检查和停止操作。
  if (
    object(value) &&
    object(value.shadow) &&
    "follower_grip" in value.shadow
  ) {
    const fallback = {
      ...value,
      shadow: { ...value.shadow, follower_grip: null },
    };
    if (isCollectorState(fallback)) return fallback;
  }
}

export function needsConfirmation(
  _state: CollectorState | undefined,
  action: CollectorAction,
) {
  return ["return_home", "shadow_on", "shadow_off", "stop"].includes(action);
}

export function canStopShadowStartup(state?: CollectorState) {
  return (
    state?.shadow.state === "starting" &&
    state.shadow.gripper_open_on_start === true &&
    state.state !== "homing" &&
    state.state !== "stopping"
  );
}

// 仅用于界面提示，执行时由 DataCenter 复核现场状态和双臂锁归属。
export function blockedReason(
  state: CollectorState,
  action: CollectorAction,
): string | null {
  const { shadow, preview, control, session } = state;
  if (action === "stop") return null;
  if (state.motion_task) return "请先停止左臂标定任务";
  if (session !== null || state.state === "recording")
    return "请先停止数据采集";
  if (action === "shadow_off" && canStopShadowStartup(state)) return null;
  if (["homing", "starting", "stopping"].includes(state.state))
    return state.text || "采集台正在执行任务";
  if (state.state === "replaying") return "请先停止左臂回放";
  if (action === "preview_on" || action === "preview_off") {
    if (!preview.enabled) return "未配置相机预览";
    if (action === "preview_on") return preview.user_on ? "预览已开启" : null;
    return preview.user_on ? null : "预览未开启";
  }
  if (action === "return_home" && shadow.state === "starting")
    return "请等待影子模式启动完成后再回 HOME";
  if (action === "return_home" && shadow.state === "stopping")
    return "请等待影子模式停止后再回 HOME";
  if (shadow.busy || ["starting", "stopping"].includes(shadow.state))
    return shadow.msg || "正在切换影子模式";
  if (action === "shadow_off")
    return shadow.state === "off" ? "影子模式未开启" : null;

  const arms = [control.left, control.right];
  if (
    action === "start" ||
    (action === "return_home" && shadow.state === "on")
  ) {
    if (shadow.state !== "on") return "影子模式未开启";
    if (!arms.every((arm) => arm.owned && arm.held === true))
      return "影子模式尚未取得双臂控制权";
    if (action === "return_home") return null;
    if (
      !preview.enabled ||
      !preview.user_on ||
      !preview.wrist ||
      !preview.gemini
    )
      return preview.error || "请等待三路相机画面就绪";
    return null;
  }
  if (shadow.state === "on" && action === "shadow_on") return "影子模式已开启";
  if (shadow.state !== "off") return "请先关闭影子模式";
  if (arms.some((arm) => arm.held === null))
    return "无法确认双臂控制锁是否空闲";
  return arms.every((arm) => arm.held === false && !arm.owned)
    ? null
    : "双臂控制锁须同时空闲";
}
