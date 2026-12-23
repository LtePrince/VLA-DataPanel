import { useRef, useState } from "react";
import { Repeat2, SlidersHorizontal, TriangleAlert } from "lucide-react";
import {
  armIssue,
  armNames,
  armSides,
  controlLabel,
  switchBlock,
  type ArmPair,
} from "@/components/arm/control";
import {
  sources,
  motions,
  type Mode,
  type ModeRequest,
  validModeRequest,
} from "@/lib/armMode";
import type { CollectorState } from "@/lib/collector";
import type { ArmSide } from "@/lib/api/routes";
import { Modal } from "./CollectorDialog";
import {
  InitializeController,
  type ResetController,
} from "./InitializeController";
import styles from "./ControlPanel.module.css";
import common from "./Collector.module.css";

type Props = {
  pair?: ArmPair;
  state?: CollectorState;
  live: boolean;
  pending: boolean;
  onApply: (side: ArmSide, command: ModeRequest) => Promise<void>;
};

type Selection = {
  side: ArmSide;
  current: Mode;
  target: Mode;
};

function Modes({
  source,
  motion,
  disabled,
  onChange,
}: {
  source?: string | null;
  motion?: string | null;
  disabled: boolean;
  onChange: (patch: Partial<Mode>) => void;
}) {
  return (
    <>
      <div className="segmented" role="group" aria-label="控制模式">
        {sources.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={source === value}
            disabled={disabled || source === value}
            onClick={() => onChange({ control_mode: value })}
          >
            {value === "CAN_CTRL" ? "CAN" : "WEB"}
          </button>
        ))}
      </div>
      <div className="segmented" role="group" aria-label="运动模式">
        {motions.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={motion === value}
            disabled={disabled || motion === value}
            onClick={() => onChange({ mode_feedback: value })}
          >
            {value}
          </button>
        ))}
      </div>
    </>
  );
}

export function ControlPanel({
  pair,
  state,
  live,
  pending,
  onApply,
  onReset,
}: Props & { onReset: ResetController }) {
  const [selection, setSelection] = useState<Selection>();
  const autoMode = state?.sdk_auto_motion_mode;
  const sdkStatus =
    (autoMode === undefined
      ? "未知"
      : autoMode
        ? "开启 (True)"
        : "关闭 (False)") + " · 只读";
  const sdkLabel = "SDK 自动切换运动模式 · " + sdkStatus;
  return (
    <section className={`panel ${styles.panel}`} aria-label="控制面板">
      <header className={styles.heading}>
        <h2 className="panel-heading">
          <SlidersHorizontal size={17} />
          控制面板
        </h2>
        <span
          className={styles.sdk}
          role="img"
          aria-label={sdkLabel}
          tabIndex={0}
          data-tooltip-label="SDK 自动切换运动模式"
          data-tooltip={sdkStatus}
          data-enabled={autoMode ?? "unknown"}
        >
          <Repeat2 size={17} aria-hidden="true" />
        </span>
      </header>
      <div className={styles.arms}>
        {armSides.map((side) => {
          const reading = pair?.[side];
          const data = reading?.feedback;
          const blocked = pending ? "操作处理中" : switchBlock(state, reading);
          const issue =
            state?.shadow.state === "off" && data?.mode_issue
              ? data.mode_issue
              : armIssue(reading);
          const status = issue ?? "模式就绪";
          return (
            <div
              className={styles.arm}
              key={side}
              role="group"
              aria-label={armNames[side]}
            >
              <div className={styles.name}>
                <strong>{armNames[side]}</strong>
                <span
                  className={styles.light}
                  role="img"
                  aria-label={status}
                  tabIndex={0}
                  data-tooltip={status}
                  data-tooltip-label={armNames[side]}
                  data-tooltip-tone={issue ? "warning" : "ready"}
                  data-state={
                    !data
                      ? reading?.error
                        ? "error"
                        : "unknown"
                      : issue
                        ? "blocked"
                        : "ready"
                  }
                />
              </div>
              <InitializeController
                side={side}
                reading={reading}
                state={state}
                live={live}
                pending={pending}
                onReset={onReset}
              />
              <div
                className={styles.modes}
                data-tooltip={blocked ?? undefined}
                data-tooltip-tone="warning"
                tabIndex={blocked ? 0 : undefined}
              >
                <Modes
                  source={data?.control_mode}
                  motion={data?.mode_feedback}
                  disabled={!!blocked}
                  onChange={(patch) => {
                    if (!data || blocked) return;
                    const current = {
                      control_mode: data.control_mode,
                      mode_feedback: data.mode_feedback,
                    } as Mode;
                    setSelection({
                      side,
                      current,
                      target: { ...current, ...patch },
                    });
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      {selection && (
        <ConfirmMode
          selection={selection}
          pair={pair}
          state={state}
          live={live}
          onClose={() => setSelection(undefined)}
          onApply={onApply}
          pending={pending}
        />
      )}
    </section>
  );
}

function ConfirmMode({
  selection,
  onClose,
  pair,
  state,
  pending,
  live,
  onApply,
}: Props & {
  selection: Selection;
  onClose: () => void;
}) {
  const { side, current } = selection;
  const [target, setTarget] = useState(selection.target);
  const [speed, setSpeed] = useState("50");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const sent = useRef(false);
  const reading = pair?.[side];
  const data = reading?.feedback;
  const changed =
    data?.control_mode !== current.control_mode ||
    data.mode_feedback !== current.mode_feedback;
  const reason = changed
    ? "现场状态已变化，请关闭后重新核对"
    : switchBlock(state, reading);
  // 断线、模式改变或控制锁变化后，原来的确认不再恢复有效。
  if (!saving && !error && reason) setError(reason);
  const input = {
    ...target,
    expected_control_mode: current.control_mode,
    expected_mode_feedback: current.mode_feedback,
    speed_percent: Number(speed),
    confirmed,
  };
  const disabled =
    !!(pending || saving || error || reason) || !validModeRequest(input);
  async function submit() {
    if (sent.current || disabled || !validModeRequest(input)) return;
    sent.current = true;
    setSaving(true);
    try {
      await onApply(side, input);
      onClose();
    } catch (e) {
      setError((e as Error).message + "。请关闭后核对实际模式。");
      setSaving(false);
    }
  }

  return (
    <Modal
      title={armNames[side] + " · 切换模式"}
      onClose={onClose}
      locked={saving}
    >
      <p>
        当前 · {controlLabel(current.control_mode)} / {current.mode_feedback}
      </p>
      <div className={styles.target}>
        <strong>目标模式</strong>
        <div className={styles.modes}>
          <Modes
            source={target.control_mode}
            motion={target.mode_feedback}
            disabled={saving || !!error}
            onChange={(patch) => {
              setTarget({ ...target, ...patch });
              setConfirmed(false);
            }}
          />
        </div>
        <label className={styles.speed}>
          速度比例
          {live && <span>随模式写入</span>}
          <input
            type="number"
            aria-label="速度比例"
            min="1"
            max="100"
            step="1"
            value={speed}
            disabled={saving || !!error}
            onChange={(event) => {
              setSpeed(event.target.value);
              setConfirmed(false);
            }}
          />{" "}
          %
        </label>
      </div>
      <div className={styles.safety}>
        <p className={common.warning}>
          <TriangleAlert size={14} aria-hidden="true" />
          {live
            ? "切换时不发送持位目标，机械臂可能下坠或移动。"
            : "演示操作，仅更新当前页面。"}
        </p>
        <label className={common.check}>
          <input
            type="checkbox"
            checked={confirmed}
            disabled={saving || !!reason || !!error}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          其他控制已停，机械臂静止且撑稳，周围无人，急停可用
        </label>
      </div>
      {!saving && (error || reason) && (
        <p role="alert" className={common.warning}>
          {error || reason}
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
          {saving ? "等待反馈…" : "确认切换"}
        </button>
      </footer>
    </Modal>
  );
}
