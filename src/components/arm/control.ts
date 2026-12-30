import type { ArmSide } from "@/lib/api/routes";
import type { CollectorAction, CollectorState } from "@/lib/collector";
import type { ArmFeedback, Reading } from "./useArmFeedback";

export const armSides = ["left", "right"] as const;
export const armNames = { left: "左臂（从臂）", right: "右臂（主臂）" };
export type ArmPair = Record<ArmSide, Reading>;

export function controlLabel(value?: string | null) {
  return value === "ETHERNET_CONTROL_MODE" ? "WEB_MODE" : value || "—";
}

export function startupModeIssue(
  side: ArmSide,
  mode: Pick<ArmFeedback, "control_mode" | "mode_feedback">,
) {
  if (mode.control_mode !== "CAN_CTRL") return "请切换至 CAN";
  if (mode.mode_feedback === "MOVE_MIT") return null;
  if (side === "right") return "请切换至 MOVE_MIT";
  return mode.mode_feedback === "MOVE_J" ? null : "请切换至 MOVE_J 或 MOVE_MIT";
}

export function armIssue(reading?: Reading, standaloneHome = false) {
  const arm = reading?.feedback;
  if (!arm) return reading?.error || "等待反馈";
  if (arm.age_ms > 150) return "反馈已过期";
  // null 表示独立回位检查通过。旧后端未提供该字段时沿用启动检查。
  const issue =
    standaloneHome && arm.home_issue !== undefined
      ? arm.home_issue
      : arm.startup_issue;
  if (typeof issue === "string" && issue) return issue;
  const modeIssue = startupModeIssue(arm.side, arm);
  if (modeIssue) return modeIssue;
  if (
    issue !== null ||
    arm.arm_status !== "NORMAL" ||
    arm.error_code !== 0 ||
    arm.teach_status !== "DISABLED" ||
    arm.joints.some((j) => !j.enabled)
  )
    return "未通过启动检查";
  return null;
}

export function inHomeMargin(pair?: ArmPair) {
  return armSides.some((side) => {
    const arm = pair?.[side].feedback;
    return arm?.home_issue === null && !!arm.startup_issue;
  });
}

export function alignmentIssue(pair?: ArmPair) {
  const left = pair?.left.feedback,
    right = pair?.right.feedback;
  if (!left || !right) return "等待双臂反馈";
  const differences = left.joints.map((j, i) =>
    Math.abs(j.position_rad - right.joints[i].position_rad),
  );
  const max = Math.max(...differences);
  if (max <= Math.PI / 60) return null;
  return {
    label: "运动后跟随误差大于 3°，请回 HOME 校正",
    detail: `J${differences.indexOf(max) + 1} 相差 ${((max * 180) / Math.PI).toFixed(2)}°`,
  };
}

export function startupBlock(
  pair: ArmPair | undefined,
  state: CollectorState,
  action: CollectorAction,
) {
  if (!["return_home", "shadow_on", "start"].includes(action)) return null;
  const standaloneHome =
    action === "return_home" && state.shadow.state === "off";
  for (const side of armSides) {
    const reading = pair?.[side];
    const issue = armIssue(reading, standaloneHome);
    const label = side === "left" ? "左臂" : "右臂";
    if (issue) return label + " · " + issue;
    const lock = state.control[side];
    const arm = reading?.feedback;
    if (
      !arm ||
      arm.lock_held === null ||
      arm.lock_held !== lock.held ||
      (lock.held && lock.pid !== arm.lock_pid)
    )
      return label + " · 等待确认控制锁";
  }
  return action === "shadow_on" ? alignmentIssue(pair) : null;
}

export function controlBlock(state: CollectorState | undefined, side: ArmSide) {
  if (!state) return "等待数据中心连接";
  if (state.motion_task) return "请先停止左臂标定任务";
  if (state.state === "replaying") return "请先停止左臂回放";
  if (
    state.shadow.state !== "off" ||
    state.shadow.busy ||
    state.session !== null ||
    !["idle", "error"].includes(state.state)
  )
    return "请先停止采集、影子模式和回 HOME";
  const lock = state.control[side];
  if (lock.held !== false || lock.owned) return "控制锁未释放";
  return null;
}

export function switchBlock(
  state: CollectorState | undefined,
  reading?: Reading,
) {
  const arm = reading?.feedback;
  if (!arm) return reading?.error || "等待反馈";
  const issue = controlBlock(state, arm.side);
  if (issue) return issue;
  if (arm.lock_held !== false) return "控制锁未释放";
  if (arm.age_ms > 150 || arm.mode_issue !== null)
    return arm.mode_issue || "切换条件未确认";
  if (
    !["CAN_CTRL", "ETHERNET_CONTROL_MODE"].includes(arm.control_mode ?? "") ||
    !["MOVE_MIT", "MOVE_J"].includes(arm.mode_feedback ?? "")
  )
    return "当前模式不支持切换";
  return null;
}
