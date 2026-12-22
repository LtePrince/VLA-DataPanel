import {
  Activity,
  CircleHelp,
  Crosshair,
  LockKeyhole,
  LockKeyholeOpen,
  Orbit,
} from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { controlLabel } from "./control";
import { asLength, type ArmSample, type Readings } from "./samples";
import styles from "./ArmStatus.module.css";

function Value({
  label,
  value,
  unit,
}: {
  label: string;
  value?: string;
  unit: string;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value === undefined ? (
          "—"
        ) : (
          <>
            {value} <small>{unit}</small>
          </>
        )}
      </dd>
    </div>
  );
}

function LockState({ held }: { held: boolean | null }) {
  const Lock = held ? LockKeyhole : LockKeyholeOpen;
  return (
    <div>
      <dt>
        控制锁
        <button popoverTarget="lock-info" aria-label="控制锁说明">
          <CircleHelp size={14} />
        </button>
      </dt>
      <dd
        className={
          held === null ? undefined : held ? styles.occupied : styles.free
        }
      >
        {held !== null && <Lock size={14} />}
        {held === null ? "—" : held ? "已占用" : "空闲"}
      </dd>
    </div>
  );
}

function motionLabel(value: string | null) {
  if (value === "REACH_TARGET_POS_SUCCESSFULLY") return "已到位";
  if (value === "REACH_TARGET_POS_FAILED") return "未到位";
  return value ?? "—";
}

export function ArmReadings({
  readings: arm,
  sample,
}: {
  readings: Readings;
  sample?: ArmSample;
}) {
  const metres = usePreference("length") === "m";
  const radians = usePreference("angle") === "rad";
  const angleUnit = radians ? "rad" : "°";
  const lengthUnit = metres ? "m" : "mm";
  function angle(rad: number) {
    return (radians ? rad : (rad * 180) / Math.PI).toFixed(3);
  }
  const enabled = arm.joints.every((j) => j.enabled !== null)
    ? arm.joints.filter((j) => j.enabled).length
    : null;
  return (
    <div className={styles.sidebar}>
      <section className={`panel ${styles.card}`} aria-label="位置姿态">
        <h2>
          <Crosshair size={18} />
          位置姿态
        </h2>
        <dl className={styles.pairs}>
          {["X", "Y", "Z"].map((axis, i) => (
            <Value
              key={axis}
              label={axis}
              unit={lengthUnit}
              value={
                arm.position_m
                  ? (arm.position_m[i] * (metres ? 1 : 1000)).toFixed(
                      metres ? 5 : 3,
                    )
                  : undefined
              }
            />
          ))}
          {["Rx", "Ry", "Rz"].map((axis, i) => (
            <Value
              key={axis}
              label={axis}
              unit={angleUnit}
              value={
                arm.orientation_rad ? angle(arm.orientation_rad[i]) : undefined
              }
            />
          ))}
        </dl>
      </section>
      <section className={`panel ${styles.card}`} aria-label="关节角度">
        <header>
          <h2>
            <Orbit size={18} />
            关节角度
          </h2>
          <span className={styles.enabled}>
            关节使能 {enabled === null ? "—" : enabled + " / 7"}
          </span>
        </header>
        <dl className={`${styles.pairs} ${styles.angles}`}>
          {arm.joints.map((j) => (
            <Value
              key={j.index}
              label={`J${j.index}`}
              value={angle(j.position_rad)}
              unit={angleUnit}
            />
          ))}
        </dl>
      </section>
      <section className={`panel ${styles.card}`} aria-label="运动状态">
        <h2>
          <Activity size={18} />
          运动状态
        </h2>
        <dl className={styles.state}>
          <div>
            <dt>控制模式</dt>
            <dd>{controlLabel(arm.control_mode)}</dd>
          </div>
          <div>
            <dt>运动模式</dt>
            <dd>{arm.mode_feedback ?? "—"}</dd>
          </div>
          <div>
            <dt>执行状态</dt>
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
            <dd className={arm.error_code ? styles.occupied : undefined}>
              {arm.error_code === null
                ? "—"
                : "0x" +
                  arm.error_code.toString(16).toUpperCase().padStart(4, "0")}
            </dd>
          </div>
          <LockState held={arm.lock_held} />
          <div>
            <dt>持锁进程</dt>
            <dd>
              {sample?.lock?.who}{" "}
              {arm.lock_held === false
                ? "无"
                : arm.lock_pid === null
                  ? "—"
                  : "PID " + arm.lock_pid}
            </dd>
          </div>
          <div>
            <dt>{sample ? "距上次反馈" : "反馈采样延迟"}</dt>
            <dd>{arm.age_ms.toFixed(1)} ms</dd>
          </div>
          {sample && (
            <>
              {sample.lock && (
                <div>
                  <dt>持锁主机</dt>
                  <dd>{sample.lock.host}</dd>
                </div>
              )}
              <div>
                <dt>夹爪开度</dt>
                <dd>
                  {asLength(sample.opening, metres)} {lengthUnit}
                </dd>
              </div>
              <div>
                <dt>反馈频率</dt>
                <dd>{sample.feedbackHz} Hz</dd>
              </div>
              <div>
                <dt>发送丢帧</dt>
                <dd>{sample.txDrops} 帧</dd>
              </div>
            </>
          )}
        </dl>
        <div popover="auto" id="lock-info" className={styles.explain}>
          <strong>CAN 通道协作锁</strong>
          <p>
            UMI 和 DataCenter
            通过同一把文件锁避免同时发送指令。空闲只表示没有协作进程持锁。控制器是否接受
            CAN 指令，还要看控制模式、关节使能和故障状态。
          </p>
        </div>
      </section>
    </div>
  );
}
