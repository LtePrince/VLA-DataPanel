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

type ArmControl = {
  held: boolean | null;
  pid: number | null;
  owned: boolean;
};

export type CollectorState = {
  session: string | null;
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
    (value.sdk_auto_motion_mode === undefined ||
      typeof value.sdk_auto_motion_mode === "boolean") &&
    typeof value.state === "string" &&
    ["idle", "homing", "recording", "starting", "stopping", "error"].includes(
      value.state,
    ) &&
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

export function needsConfirmation(
  _state: CollectorState | undefined,
  action: CollectorAction,
) {
  return ["return_home", "shadow_on", "shadow_off", "stop"].includes(action);
}

// 仅用于界面提示，执行时由 DataCenter 复核现场状态和双臂锁归属。
export function blockedReason(
  state: CollectorState,
  action: CollectorAction,
): string | null {
  const { shadow, preview, control, session } = state;
  if (action === "stop") return null;
  if (session !== null || state.state === "recording")
    return "请先停止数据采集";
  if (["homing", "starting", "stopping"].includes(state.state))
    return state.text || "采集台正在执行任务";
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
