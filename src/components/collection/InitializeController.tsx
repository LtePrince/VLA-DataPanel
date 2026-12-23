import { useRef, useState } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { armNames, controlBlock, controlLabel } from "@/components/arm/control";
import type { Reading } from "@/components/arm/useArmFeedback";
import type { ArmSide } from "@/lib/api/routes";
import { validResetRequest, type ResetRequest } from "@/lib/armReset";
import type { CollectorState } from "@/lib/collector";
import { Modal } from "./CollectorDialog";
import styles from "./ControlPanel.module.css";
import common from "./Collector.module.css";

export type ResetController = (
  side: ArmSide,
  command: ResetRequest,
) => Promise<void>;

type Props = {
  side: ArmSide;
  reading?: Reading;
  state?: CollectorState;
  pending: boolean;
  live: boolean;
  onReset: ResetController;
};

export function InitializeController({
  side,
  reading,
  state,
  pending,
  live,
  onReset,
}: Props) {
  const [open, setOpen] = useState(false);
  // 只看采集台的任务和软件锁。缺少关节反馈时仍能发起人工复位。
  const blocked = pending ? "操作处理中" : controlBlock(state, side);
  return (
    <>
      <span
        className={styles.reset}
        data-tooltip-label={blocked ? "初始化控制器" : undefined}
        data-tooltip={blocked ?? undefined}
        data-tooltip-tone="warning"
        tabIndex={blocked ? 0 : undefined}
      >
        <button
          type="button"
          aria-label="初始化控制器"
          aria-haspopup="dialog"
          data-tooltip={blocked ? undefined : "初始化控制器"}
          disabled={!!blocked}
          onClick={() => setOpen(true)}
        >
          <RotateCcw size={18} aria-hidden="true" />
        </button>
      </span>
      {open && (
        <ConfirmReset
          side={side}
          reading={reading}
          live={live}
          blocked={blocked}
          onReset={onReset}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ConfirmReset({
  side,
  reading,
  live,
  blocked,
  onReset,
  onClose,
}: Omit<Props, "state" | "pending"> & {
  blocked: string | null;
  onClose: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<"confirm" | "sending" | "sent">("confirm");
  const [error, setError] = useState("");
  const sent = useRef(false);
  const saving = phase === "sending";
  // 失锁、任务变化或采集台断线后，不能复用旧确认。
  if (phase === "confirm" && !error && blocked)
    setError(blocked + "，请关闭后重新确认");
  const input = { confirmed, power_off_confirmed: supported };
  const disabled = saving || !!error || !!blocked || !validResetRequest(input);
  const arm = reading?.feedback;

  async function submit() {
    if (sent.current || disabled || !validResetRequest(input)) return;
    sent.current = true;
    setPhase("sending");
    try {
      await onReset(side, input);
      setPhase("sent");
    } catch (e) {
      setError((e as Error).message);
      setPhase("confirm");
    }
  }

  return (
    <Modal
      title={armNames[side] + " · 初始化控制器"}
      locked={saving}
      onClose={onClose}
    >
      <p>
        {arm?.control_mode && arm.mode_feedback
          ? `当前 · ${controlLabel(arm.control_mode)} / ${arm.mode_feedback}`
          : "暂无关节反馈，请在现场核对设备状态"}
      </p>
      {phase === "sent" ? (
        <>
          <p role="status" className={styles.receipt}>
            {live
              ? "复位请求已发送，请核对实际状态"
              : "已模拟复位，未发送硬件指令"}
          </p>
          <footer className={common.footer}>
            <button type="button" onClick={onClose}>
              完成
            </button>
          </footer>
        </>
      ) : (
        <>
          <div className={styles.resetInfo}>
            <strong>单次复位 · SDK reset()</strong>
            <p>
              仅在机械臂已使能且处于急停状态时生效，其他状态下控制器可能忽略请求。不会自动急停或切换模式。
            </p>
          </div>
          <div className={styles.safety}>
            <p className={common.warning}>
              <TriangleAlert size={14} aria-hidden="true" />
              {live
                ? "复位生效时立即断力，悬空的机械臂会下坠。"
                : "演示操作，不会发送硬件指令。"}
            </p>
            <label className={common.check}>
              <input
                type="checkbox"
                checked={confirmed}
                disabled={saving || !!error}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              其他控制已停止，运动范围内无人
            </label>
            <label className={common.check}>
              <input
                type="checkbox"
                checked={supported}
                disabled={saving || !!error}
                onChange={(event) => setSupported(event.target.checked)}
              />
              机械臂已可靠支撑，我已了解断力下坠风险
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
              {saving ? "正在发送…" : "确认复位"}
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}
