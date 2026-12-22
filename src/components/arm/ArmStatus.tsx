"use client";

import type { ArmSide } from "@/lib/api/routes";
import { useArmFeedback, type ArmFeedback } from "./useArmFeedback";
import {
  CircleHelp,
  LockKeyhole,
  LockKeyholeOpen,
  Cpu,
  Radio,
} from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { asLength, samples, type ArmSample } from "./samples";
import { JointDetails, JointTable } from "./JointDetails";
import styles from "./ArmStatus.module.css";

const sides = { left: "左臂（从臂）", right: "右臂（主臂）" } as const;

function ArmHeader({
  side,
  select,
  health,
  warning,
  name,
  channel,
  firmware,
}: {
  side: ArmSide;
  select: (value: ArmSide) => void;
  health: string;
  warning?: boolean;
  name: string;
  channel?: string;
  firmware?: string;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.title}>
        <h1>机械臂状态</h1>
        <span className={styles.health} data-warning={warning} role="status">
          {health}
        </span>
      </div>
      <div className={styles.identity} aria-live="polite" aria-atomic="true">
        <strong>{name}</strong>
        {channel && <span>{channel}</span>}
        {firmware && <span>固件 v{firmware}</span>}
      </div>
      <div
        className={styles.switcher}
        role="group"
        aria-label="切换查看的机械臂"
      >
        {(["left", "right"] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={side === item}
            aria-controls="arm-readings"
            onClick={() => select(item)}
          >
            {sides[item]}
          </button>
        ))}
      </div>
    </header>
  );
}

function ControlSummary({
  locked,
  control,
  mode,
  opening,
  age,
}: {
  locked: boolean | null;
  control: string | null;
  mode: string | null;
  opening?: number;
  age?: number;
}) {
  const metres = usePreference("length") === "m";
  const Lock = locked ? LockKeyhole : LockKeyholeOpen;
  return (
    <>
      <dl className={styles.summary}>
        <div>
          <dt>
            控制锁
            <button popoverTarget="lock-info" aria-label="控制锁说明">
              <CircleHelp size={15} />
            </button>
          </dt>
          <dd
            className={
              locked === null
                ? undefined
                : locked
                  ? styles.occupied
                  : styles.free
            }
          >
            {locked !== null && <Lock size={21} />}
            {locked === null ? "—" : locked ? "已占用" : "空闲"}
          </dd>
        </div>
        <div>
          <dt>控制模式</dt>
          <dd>{control ?? "—"}</dd>
        </div>
        <div>
          <dt>运动模式</dt>
          <dd>{mode ?? "—"}</dd>
        </div>
        <div>
          {opening !== undefined ? (
            <>
              <dt>夹爪开度</dt>
              <dd>
                {asLength(opening, metres)} <small>{metres ? "m" : "mm"}</small>
              </dd>
            </>
          ) : (
            <>
              <dt>反馈采样延迟</dt>
              <dd>
                {age?.toFixed(1)} <small>ms</small>
              </dd>
            </>
          )}
        </div>
      </dl>
      <div popover="auto" id="lock-info" className={styles.explain}>
        <strong>CAN 通道协作锁</strong>
        <p>
          UMI 和 DataCenter
          通过同一把文件锁避免同时发送指令。空闲只表示没有协作进程持锁。控制器是否接受
          CAN 指令，还要看控制模式、关节使能和故障状态。
        </p>
      </div>
    </>
  );
}

function DriverReadings({ arm }: { arm: ArmSample }) {
  return (
    <div className={styles.readings}>
      <section>
        <h2>
          <Cpu size={18} />
          驱动状态
        </h2>
        <dl>
          <div>
            <dt>关节使能</dt>
            <dd>
              <span className={styles.joints} aria-hidden="true">
                {arm.enabled.map((on, i) => (
                  <i key={i} data-enabled={on} />
                ))}
              </span>
              {arm.enabled.filter(Boolean).length} / {arm.enabled.length}
            </dd>
          </div>
          <div>
            <dt>运动状态</dt>
            <dd>{arm.motionStatus}</dd>
          </div>
          <div>
            <dt>示教状态</dt>
            <dd>{arm.teaching}</dd>
          </div>
          <div>
            <dt>故障码</dt>
            <dd>{arm.errorCode}</dd>
          </div>
        </dl>
      </section>
      <section>
        <h2>
          <Radio size={19} />
          CAN 通信
        </h2>
        <dl>
          <div>
            <dt>持锁进程</dt>
            <dd className={styles.holder}>
              {arm.lock ? (
                <>
                  {arm.lock.who} <small>PID {arm.lock.pid}</small>
                </>
              ) : (
                "无"
              )}
            </dd>
          </div>
          <div>
            <dt>反馈频率</dt>
            <dd>
              {arm.feedbackHz} <small>Hz</small>
            </dd>
          </div>
          <div>
            <dt>距上次反馈</dt>
            <dd>
              {arm.ageMs} <small>ms</small>
            </dd>
          </div>
          <div>
            <dt>发送丢帧</dt>
            <dd>
              {arm.txDrops} <small>帧</small>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

function motionLabel(value: string | null) {
  if (value === "REACH_TARGET_POS_SUCCESSFULLY") return "已到位";
  if (value === "REACH_TARGET_POS_FAILED") return "未到位";
  return value ?? "—";
}

function LiveReadings({ arm }: { arm: ArmFeedback }) {
  return (
    <>
      <ControlSummary
        locked={arm.lock_held}
        control={arm.control_mode}
        mode={arm.mode_feedback}
        age={arm.age_ms}
      />
      <div className={`${styles.detail} ${styles.live}`}>
        <JointTable live side={sides[arm.side]} joints={arm.joints} />
        <dl className={styles.more}>
          <div>
            <dt>运动状态</dt>
            <dd>{motionLabel(arm.motion_status)}</dd>
          </div>
          <div>
            <dt>示教状态</dt>
            <dd>
              {arm.teach_status === "DISABLED"
                ? "关闭"
                : (arm.teach_status ?? "—")}
            </dd>
          </div>
          <div>
            <dt>故障码</dt>
            <dd>
              {arm.error_code === null
                ? "—"
                : "0x" +
                  arm.error_code.toString(16).toUpperCase().padStart(4, "0")}
            </dd>
          </div>
          <div>
            <dt>持锁进程</dt>
            <dd>
              {arm.lock_held === false
                ? "无"
                : arm.lock_pid === null
                  ? "—"
                  : "PID " + arm.lock_pid}
            </dd>
          </div>
        </dl>
      </div>
    </>
  );
}

export function ArmStatus() {
  const { live, side, select, feedback, error } = useArmFeedback();
  const sample = live ? undefined : samples[side === "left" ? 0 : 1];
  const healthy =
    feedback?.arm_status === "NORMAL" && feedback.error_code === 0;
  return (
    <>
      <ArmHeader
        side={side}
        select={select}
        health={
          sample?.armStatus ??
          (error ? "断开" : !feedback ? "等待" : healthy ? "正常" : "待检查")
        }
        warning={live && !healthy}
        name={sample?.name ?? `NERO · ${sides[side]}`}
        channel={sample?.channel ?? feedback?.channel}
        firmware={sample?.firmware}
      />
      <section
        className={`panel ${styles.status}`}
        id="arm-readings"
        aria-label={sides[side] + "状态"}
      >
        {sample ? (
          <>
            <ControlSummary
              locked={Boolean(sample.lock)}
              control={sample.controlMode}
              mode={sample.modeFeedback}
              opening={sample.opening}
            />
            <DriverReadings arm={sample} />
            <JointDetails arm={sample} />
          </>
        ) : feedback ? (
          <LiveReadings arm={feedback} />
        ) : (
          <p className={styles.message} role="status">
            {error ? `${error}，正在重试…` : "正在读取关节反馈…"}
          </p>
        )}
      </section>
    </>
  );
}
