import { useRef, useState } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { armNames, controlBlock, controlLabel } from "@/components/arm/control";
import type { Reading } from "@/components/arm/useArmFeedback";
import type { ArmSide } from "@/lib/api/routes";
import {
  validInitializeRequest,
  type InitializeRequest,
} from "@/lib/armInitialization";
import type { CollectorState } from "@/lib/collector";
import { Modal } from "./CollectorDialog";
import styles from "./ControlPanel.module.css";
import common from "./Collector.module.css";

export type InitializeAction = (
  side: ArmSide,
  command: InitializeRequest,
) => Promise<void>;

type Props = {
  side: ArmSide;
  reading?: Reading;
  state?: CollectorState;
  pending: boolean;
  live: boolean;
  onInitialize: InitializeAction;
};

export function InitializeArm({
  side,
  reading,
  state,
  pending,
  live,
  onInitialize,
}: Props) {
  const [open, setOpen] = useState(false);
  // 只看采集台的任务和软件锁。缺少关节反馈时仍能发起人工初始化。
  const blocked = pending ? "操作处理中" : controlBlock(state, side);
  return (
    <>
      <span
        className={styles.initialize}
        data-tooltip-label={blocked ? "初始化机械臂" : undefined}
        data-tooltip={blocked ?? undefined}
        data-tooltip-tone="warning"
        tabIndex={blocked ? 0 : undefined}
      >
        <button
          type="button"
          aria-label="初始化机械臂"
          aria-haspopup="dialog"
          data-tooltip={blocked ? undefined : "初始化机械臂"}
          disabled={!!blocked}
          onClick={() => setOpen(true)}
        >
          <RotateCcw size={18} aria-hidden="true" />
        </button>
      </span>
      {open && (
        <ConfirmInitialization
          side={side}
          reading={reading}
          live={live}
          blocked={blocked}
          onInitialize={onInitialize}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ConfirmInitialization({
  side,
  reading,
  live,
  blocked,
  onInitialize,
  onClose,
}: Omit<Props, "state" | "pending"> & {
  blocked: string | null;
  onClose: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [holdConfirmed, setHoldConfirmed] = useState(false);
  const [phase, setPhase] = useState<"confirm" | "running" | "done">("confirm");
  const [error, setError] = useState("");
  const submitted = useRef(false);
  const saving = phase === "running";
  // 失锁、任务变化或采集台断线后，不能复用旧确认。
  if (phase === "confirm" && !error && blocked)
    setError(blocked + "，请关闭后重新确认");
  const input = { confirmed, enable_hold_confirmed: holdConfirmed };
  const disabled =
    saving || !!error || !!blocked || !validInitializeRequest(input);
  const arm = reading?.feedback;

  async function submit() {
    if (submitted.current || disabled || !validInitializeRequest(input)) return;
    submitted.current = true;
    setPhase("running");
    try {
      await onInitialize(side, input);
      setPhase("done");
    } catch (e) {
      setError((e as Error).message);
      setPhase("confirm");
    }
  }

  return (
    <Modal
      title={armNames[side] + " · 初始化机械臂"}
      locked={saving}
      onClose={onClose}
    >
      <p>
        {arm?.control_mode && arm.mode_feedback
          ? `当前 · ${controlLabel(arm.control_mode)} / ${arm.mode_feedback}`
          : "暂无关节反馈，请在现场核对设备状态"}
      </p>
      {phase === "done" ? (
        <>
          <p role="status" className={styles.receipt}>
            {live
              ? "已完成初始化。持位已结束，控制锁已释放，请继续可靠支撑机械臂。"
              : "已模拟初始化，未发送硬件指令"}
          </p>
          <footer className={common.footer}>
            <button type="button" onClick={onClose}>
              完成
            </button>
          </footer>
        </>
      ) : (
        <>
          <div className={styles.initializeInfo}>
            <strong>
              {side === "left"
                ? "允许反馈 · CAN / MOVE_J 或 MOVE_MIT"
                : "目标模式 · CAN / MOVE_MIT"}
            </strong>
            <p>
              按固件恢复或等待 CAN 推流，核对反馈、清除关节错误，按需使能七轴。
            </p>
            <p>
              {side === "left"
                ? "左臂不自动判定关节静止。按需请求切换至 CAN / MOVE_MIT，按七轴实测姿态发送 MIT 指令持位约 1 秒，"
                : "切换模式后按实测姿态持位约 1 秒，"}
              随后停止发送并释放控制锁。不会回 HOME、操作夹爪或自动断力复位。
            </p>
          </div>
          <div className={styles.safety}>
            <p className={common.warning}>
              <TriangleAlert size={14} aria-hidden="true" />
              {live
                ? "将使能并发送持位目标，机械臂可能移动或下坠。"
                : "演示操作，不会发送硬件指令。"}
            </p>
            <label className={common.check}>
              <input
                type="checkbox"
                checked={confirmed}
                disabled={saving || !!error}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              上位机任务已终止，其他控制已停止
            </label>
            <label className={common.check}>
              <input
                type="checkbox"
                checked={holdConfirmed}
                disabled={saving || !!error}
                onChange={(event) => setHoldConfirmed(event.target.checked)}
              />
              机械臂静止且已撑稳，周围无人，急停可用
            </label>
          </div>
          {error && (
            <p role="alert" className={common.warning}>
              {error}
            </p>
          )}
          <footer className={common.footer}>
            <button type="button" disabled={saving} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className={common.primary}
              disabled={disabled}
              onClick={submit}
            >
              {saving ? "初始化中…" : "确认初始化"}
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}
