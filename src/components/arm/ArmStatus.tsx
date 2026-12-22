"use client";

import type { ArmSide } from "@/lib/api/routes";
import { useArmFeedback } from "./useArmFeedback";
import { samples, sampleReadings } from "./samples";
import { ArmScene } from "./ArmScene";
import { ArmReadings } from "./ArmReadings";
import { JointDetails } from "./JointDetails";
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

export function ArmStatus() {
  const { live, side, select, feedback, error, refresh } = useArmFeedback();
  const sample = live ? undefined : samples[side === "left" ? 0 : 1];
  const readings = sample ? sampleReadings(sample) : feedback;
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
      <section id="arm-readings" aria-label={sides[side] + "状态"}>
        {readings ? (
          <div className={styles.workspace}>
            <ArmScene key={side} joints={readings.joints} />
            <ArmReadings readings={readings} sample={sample} />
          </div>
        ) : (
          <p className={`panel ${styles.message}`} role="status">
            {error ? `${error}，正在重试…` : "正在读取关节反馈…"}
          </p>
        )}
        <JointDetails
          joints={readings?.joints}
          side={side}
          label={sample?.side ?? sides[side]}
          timestamp={feedback?.timestamp}
          onRefresh={refresh}
        />
      </section>
    </>
  );
}
