"use client";

import { useState } from "react";
import {
  ChevronDown,
  Circle,
  Home,
  Info,
  Link2,
  LockKeyhole,
  LockKeyholeOpen,
  Settings2,
  Square,
  Video,
  VideoOff,
} from "lucide-react";
import {
  blockedReason,
  canStopShadowStartup,
  type CollectorAction,
  type CollectorState,
} from "@/lib/collector";
import { CollectionPanel } from "./CollectionPanel";
import { inHomeMargin } from "@/components/arm/control";
import { useDraft } from "./useDraft";
import { useCollector } from "./useCollector";
import { ProductPicker, useProductSelection } from "./ProductPicker";
import { CollectorDialog, type DialogKind } from "./CollectorDialog";
import { CameraGrid } from "./CameraGrid";
import { ControlPanel } from "./ControlPanel";
import styles from "./Collector.module.css";

const shadowModes = {
  off: { label: "未开启", button: "开始影子模式", action: "shadow_on" },
  starting: {
    label: "启动中",
    button: "正在开启影子模式",
    action: "shadow_on",
  },
  on: { label: "跟随中", button: "停止影子模式", action: "shadow_off" },
  homing: { label: "回位中", button: "停止影子模式", action: "shadow_off" },
  stopping: {
    label: "停止中",
    button: "正在停止影子模式",
    action: "shadow_off",
  },
  error: { label: "异常", button: "停止影子模式", action: "shadow_off" },
  unknown: { label: "状态未知", button: "开始影子模式", action: "shadow_on" },
} as const;

const gripperModes = {
  off: "夹爪配置 · 关闭",
  observe: "夹爪配置 · 仅采样",
  follow: "夹爪配置 · 左爪跟随右爪",
  invalid: "夹爪配置无效",
};

const gripPhases = {
  opening: "张开中",
  following: "跟随中",
  tightening: "加紧中",
  holding: "维持目标",
};

function duration(value: number | null | undefined) {
  const seconds = Math.floor(value ?? 0);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

function armStatus(control?: CollectorState["control"]["left"]) {
  if (!control || control.held === null) return "未知";
  if (!control.held) return "空闲";
  return (
    (control.owned ? "已接管" : "外部占用") +
    (control.pid ? ` · PID ${control.pid}` : "")
  );
}

function DemoBatches() {
  const [draft] = useDraft();
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className={styles.batches}
      open={expanded || !!draft.startedAt}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>
        模拟批次与质检
        <ChevronDown size={16} />
      </summary>
      <CollectionPanel />
    </details>
  );
}

export function CaptureWorkspace() {
  const {
    state,
    pair,
    changeMode,
    initializeArm,
    reasonFor,
    live,
    offline,
    notice,
    pending,
    execute,
    saveHome,
    localHome,
  } = useCollector();
  const { product, recent, select } = useProductSelection();
  const [dialog, setDialog] = useState<{
    kind: DialogKind;
    session: string | null;
    shadow: string;
    expired?: boolean;
  }>();
  const recording = !!state?.session || state?.state === "recording";
  const saving = recording && state?.state === "stopping";
  const preview = !!state?.preview.user_on;
  const shadowState =
    state?.state === "homing" && state.shadow.state === "on"
      ? "homing"
      : (state?.shadow.state ?? "unknown");
  const canStopStartup = canStopShadowStartup(state);
  const shadow = canStopStartup ? shadowModes.on : shadowModes[shadowState];
  const shadowLabel = `影子模式：${shadowModes[shadowState].label}`;
  const gripperMode = state?.shadow.gripper_mode;
  const following = shadowState === "on";
  const grip =
    following || shadowState === "starting"
      ? state?.shadow.follower_grip
      : null;
  const aligning = canStopStartup && grip?.phase === "opening";
  const gripLabel = grip ? `左爪 · ${gripPhases[grip.phase]}` : undefined;
  const cameraAction = preview ? "preview_off" : "preview_on";
  const recordAction = recording ? "stop" : "start";

  function reason(action: CollectorAction | "edit") {
    if (!state || pending) return pending ? "操作处理中" : "等待数据中心连接";
    if (saving) return "正在保存采集数据";
    if (state.shadow.busy && action === cameraAction) return "正在切换影子模式";
    if (action === "edit") {
      if (state.shadow.state !== "off") return "请先关闭影子模式";
      return blockedReason(state, "return_home");
    }
    return reasonFor(action);
  }
  function request(action: CollectorAction | "edit") {
    if (!state || pending || (action !== "edit" && reason(action))) return;
    if (
      action === "start" ||
      action === "stop" ||
      action === "preview_on" ||
      action === "preview_off"
    ) {
      // 点击「停止采集」即确认结束当前会话。
      void execute(action, action === "stop", { product });
    } else
      setDialog({
        kind: action,
        session: state.session,
        shadow: state.shadow.state,
      });
  }
  function control(action: CollectorAction | "edit") {
    const why = action === "edit" && state && !pending ? null : reason(action);
    const tip =
      typeof why === "string" ? { label: undefined, detail: why } : why;
    return {
      disabled: !!why,
      "data-tooltip-label": tip?.label,
      "data-tooltip":
        action === "start" && !following ? undefined : tip?.detail,
      "data-tooltip-tone": "warning",
      onClick: () => request(action),
    };
  }
  const warning = offline || notice || state?.error || state?.preview.error;
  const changed =
    dialog &&
    (dialog.session !== state?.session || dialog.shadow !== shadowState);
  const blocked = dialog && reason(dialog.kind);
  // 影子状态或回位条件改变后，不能复用上次确认。
  if (dialog?.kind === "return_home" && !dialog.expired && (changed || blocked))
    setDialog({ ...dialog, expired: true });
  const dialogReason =
    dialog &&
    (dialog.expired || changed ? "现场状态已变化，请关闭后重新核对" : blocked);
  const shadowHint =
    state?.shadow.busy || state?.shadow.state === "error"
      ? state.shadow.msg
      : null;
  return (
    <>
      <header className={styles.header}>
        <h1>数据采集</h1>
        <span
          className={styles.status}
          data-warn={!!offline || !!state?.error || aligning}
          data-recording={recording}
        >
          {offline
            ? "连接中断"
            : pending
              ? "处理中"
              : aligning
                ? "夹爪对位中"
                : (state?.text ?? "正在连接")}
        </span>
        <button className={styles.action} {...control(cameraAction)}>
          {preview ? <VideoOff size={16} /> : <Video size={16} />}
          {preview ? "关闭预览" : "开启预览"}
        </button>
      </header>
      {warning && (
        <p className={styles.alert} role="alert">
          {warning}
        </p>
      )}
      <ControlPanel
        pair={pair}
        state={state}
        pending={pending}
        live={live}
        onApply={changeMode}
        onInitialize={initializeArm}
      />
      <div className={styles.workspace}>
        <section aria-label="采集控制" className={`panel ${styles.console}`}>
          <section>
            <h2 className="panel-heading">
              <LockKeyhole size={17} />
              控制锁
            </h2>
            <dl className={styles.locks}>
              {(["left", "right"] as const).map((side) => {
                const arm = state?.control[side];
                return (
                  <div key={side}>
                    <dt>{side === "left" ? "左臂（从臂）" : "右臂（主臂）"}</dt>
                    <dd data-warn={arm?.held && !arm.owned}>
                      {arm?.held === false ? (
                        <LockKeyholeOpen size={13} />
                      ) : (
                        <LockKeyhole size={13} />
                      )}
                      {armStatus(arm)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
          <div className={styles.home}>
            <button className={styles.action} {...control("edit")}>
              <Settings2 size={16} />
              设置 HOME 点
            </button>
            <button className={styles.action} {...control("return_home")}>
              <Home size={16} />回 HOME
            </button>
          </div>
          <section className={styles.section}>
            <div className={styles.line}>
              <h2 className="panel-heading">
                <Link2 size={18} />
                影子模式
              </h2>
              {aligning && (
                <small className={styles.alignment} role="status">
                  请松开右爪
                </small>
              )}
              <span
                className={styles.shadowLight}
                data-state={shadowState}
                role="img"
                aria-label={shadowLabel}
                tabIndex={0}
                data-tooltip-label={gripperMode && shadowLabel}
                data-tooltip={
                  gripperMode ? gripperModes[gripperMode] : shadowLabel
                }
                data-tooltip-tone={
                  shadowState === "error" || gripperMode === "invalid"
                    ? "warning"
                    : following
                      ? "ready"
                      : undefined
                }
              />
            </div>
            <button className={styles.action} {...control(shadow.action)}>
              {shadow.button}
            </button>
            <div
              className={styles.grip}
              hidden={!grip}
              role="group"
              aria-label={gripLabel}
              tabIndex={grip ? 0 : undefined}
              data-tooltip-label={gripLabel}
              data-tooltip={
                grip
                  ? "负载 / 限矩显示舵机负载和扭矩上限的原始读数。不能据此判断是否夹稳，也不能换算为指尖力。"
                  : undefined
              }
            >
              {grip && (
                <>
                  <span>
                    左爪 <b>{grip.width_mm.toFixed(1)}</b> mm
                  </span>
                  <span>
                    负载{" "}
                    <b>
                      {grip.load} / {grip.torque_limit}
                    </b>{" "}
                    <Info size={13} aria-hidden="true" />
                  </span>
                </>
              )}
            </div>
            {shadowHint && shadowHint !== warning && (
              <p className={styles.hint}>{shadowHint}</p>
            )}
          </section>
          <section className={styles.section}>
            <dl className={styles.stats}>
              <div>
                <dt>采集时长</dt>
                <dd>{state ? duration(state.ep_time) : "—"}</dd>
              </div>
              <div>
                <dt>{recording ? "已采样" : "上次保存样本数"}</dt>
                <dd>
                  {state
                    ? (recording ? state.ep : state.ep_saved).toLocaleString(
                        "zh-CN",
                      )
                    : "—"}
                </dd>
              </div>
            </dl>
            <ProductPicker
              product={recording ? state?.product : product}
              recent={recent}
              select={select}
              recording={recording}
              disabled={!state || recording || pending}
            />
            <button
              className={`${styles.action} ${recording ? styles.stop : styles.primary}`}
              {...control(recordAction)}
            >
              {recording ? (
                <Square size={13} fill="currentColor" />
              ) : (
                <Circle size={12} fill="currentColor" />
              )}
              {saving ? "正在保存" : recording ? "停止采集" : "开始采集"}
            </button>
            {state?.session && (
              <p className={styles.hint}>会话 {state.session}</p>
            )}
          </section>
        </section>
        <CameraGrid
          live={live}
          preview={state?.preview}
          recording={recording}
        />
      </div>
      {!live && <DemoBatches />}
      {dialog && (
        <CollectorDialog
          kind={dialog.kind}
          homeMargin={
            dialog.kind === "return_home" &&
            shadowState === "off" &&
            inHomeMargin(pair)
          }
          shadow={state?.shadow}
          local={live ? undefined : localHome}
          reason={
            dialogReason && typeof dialogReason === "object"
              ? `${dialogReason.label}（${dialogReason.detail}）`
              : (dialogReason ?? null)
          }
          onClose={() => setDialog(undefined)}
          onSave={saveHome}
          onConfirm={(revision) => {
            if (dialog.kind === "edit" || dialogReason) return;
            const home =
              dialog.kind === "return_home" && revision
                ? { revision, resumeShadow: dialog.shadow === "on" }
                : undefined;
            void execute(dialog.kind, true, { home });
            setDialog(undefined);
          }}
        />
      )}
    </>
  );
}
