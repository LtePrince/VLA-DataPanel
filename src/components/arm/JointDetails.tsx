import { ChevronDown, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { usePreference } from "@/components/settings/preferences";
import type { ArmSide } from "@/lib/api/routes";
import { sampleParameters } from "./samples";
import { useMotorParameters, type MotorParameters } from "./useMotorParameters";
import type { Joint, MotorFlags } from "./useArmFeedback";
import styles from "./JointDetails.module.css";

const tabs = ["机械臂状态", "电机状态"];
const alarms: Record<keyof MotorFlags, string> = {
  voltage_low: "电源电压低",
  motor_overheat: "电机过温",
  overcurrent: "过流",
  driver_overheat: "驱动过温",
  collision: "碰撞保护",
  driver_error: "驱动故障",
  stall: "堵转保护",
};

function numberText(value: number | null | undefined, decimals = 1) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(decimals)
    : "—";
}

function Columns({ title }: { title: string }) {
  return (
    <tr className={styles.columns}>
      <th scope="col">{title}</th>
      {Array.from({ length: 7 }, (_, i) => (
        <th key={i} scope="col">
          J{i + 1}
        </th>
      ))}
    </tr>
  );
}

function Row({
  label,
  unit,
  values,
}: {
  label: string;
  unit?: string;
  values: ReactNode[];
}) {
  return (
    <tr>
      <th scope="row">
        {label}
        {unit && <small> ({unit})</small>}
      </th>
      {values.map((value, index) => (
        <td key={index}>{value}</td>
      ))}
    </tr>
  );
}

function FeedbackTable({ joints, side }: { joints: Joint[]; side: string }) {
  const radians = usePreference("angle") === "rad";
  const unit = radians ? "rad" : "°";
  function angle(value: number | null) {
    return value === null
      ? "—"
      : numberText(radians ? value : (value * 180) / Math.PI, radians ? 3 : 2);
  }
  return (
    <div
      className={styles.scroller}
      tabIndex={0}
      role="region"
      aria-label="七轴实时读数"
    >
      <table aria-label={side + "关节反馈"}>
        <thead>
          <Columns title="基本信息" />
        </thead>
        <tbody>
          <Row
            label="关节角度"
            unit={unit}
            values={joints.map((j) => angle(j.position_rad))}
          />
          <Row
            label="关节速度"
            unit={unit + "/s"}
            values={joints.map((j) => angle(j.velocity_rad_s))}
          />
          <Row
            label="估算力矩"
            unit="N·m"
            values={joints.map((j) => numberText(j.torque_nm, 2))}
          />
          <Row
            label="总线电压"
            unit="V"
            values={joints.map((j) => numberText(j.bus_voltage_v))}
          />
          <Row
            label="驱动温度"
            unit="°C"
            values={joints.map((j) => numberText(j.driver_temp_c))}
          />
          <Row
            label="电机温度"
            unit="°C"
            values={joints.map((j) => numberText(j.motor_temp_c))}
          />
          <Row
            label="总线电流"
            unit="mA"
            values={joints.map((j) => numberText(j.bus_current_ma, 0))}
          />
          <Row
            label="电机电流"
            unit="mA"
            values={joints.map((j) => numberText(j.motor_current_ma, 0))}
          />
        </tbody>
        <tbody>
          <Columns title="状态信息" />
          <Row
            label="关节使能"
            values={joints.map((j) =>
              j.enabled === null ? "—" : j.enabled ? "开" : "关",
            )}
          />
          {(Object.keys(alarms) as (keyof MotorFlags)[]).map((key) => (
            <Row
              key={key}
              label={alarms[key]}
              values={joints.map((j) => {
                const flag = j.flags?.[key];
                return typeof flag !== "boolean" ? (
                  "—"
                ) : flag ? (
                  <strong className={styles.alarm}>是</strong>
                ) : (
                  "否"
                );
              })}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const jointLimits = [
  ["max_angle_deg", "最大角度", "°", 1],
  ["min_angle_deg", "最小角度", "°", 1],
  ["max_velocity_rad_s", "最大速度", "rad/s", 2],
  ["max_acceleration_rad_s2", "最大加速度", "rad/s²", 2],
  ["collision_level", "碰撞等级", "", 0],
] as const;

const flangeLimits = [
  ["linear_velocity_m_s", "线速度", "m/s"],
  ["angular_velocity_rad_s", "角速度", "rad/s"],
  ["linear_acceleration_m_s2", "线加速度", "m/s²"],
  ["angular_acceleration_rad_s2", "角加速度", "rad/s²"],
] as const;

function MotorTable({ parameters }: { parameters?: MotorParameters }) {
  return (
    <>
      <div
        className={styles.scroller}
        tabIndex={0}
        role="region"
        aria-label="七轴电机参数"
      >
        <table aria-label="关节限制">
          <thead>
            <Columns title="关节限制" />
          </thead>
          <tbody>
            {jointLimits.map(([field, label, unit, digits]) => (
              <Row
                key={field}
                label={label}
                unit={unit}
                values={Array.from({ length: 7 }, (_, i) =>
                  numberText(parameters?.joints[i][field], digits),
                )}
              />
            ))}
          </tbody>
        </table>
      </div>
      <h3>末端参数</h3>
      <dl className={styles.limits}>
        {flangeLimits.map(([field, label, unit]) => (
          <div key={field}>
            <dt>{label}</dt>
            <dd>
              {numberText(parameters?.flange[field])} <small>{unit}</small>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function JointDetails({
  joints,
  side,
  label,
  timestamp,
  onRefresh,
}: {
  joints?: Joint[];
  side: ArmSide;
  label: string;
  timestamp?: number;
  onRefresh: () => void;
}) {
  const [tab, setTab] = useState(0);
  const utc = usePreference("time") === "utc";
  const motor = useMotorParameters(side);
  if (!joints) return null;
  const live = timestamp !== undefined;
  const lastUpdate = tab === 0 ? timestamp : motor.snapshot?.timestamp;
  const pending = tab === 1 && motor.pending;
  return (
    <details className={`panel ${styles.detail}`} open={live}>
      <summary>
        关节与电机详情
        <ChevronDown size={16} />
      </summary>
      <div className={styles.bar}>
        <div role="tablist" aria-label="设备状态">
          {tabs.map((label, i) => (
            <button
              key={label}
              role="tab"
              id={`joint-tab-${i}`}
              aria-controls={`joint-panel-${i}`}
              tabIndex={tab === i ? 0 : -1}
              aria-selected={tab === i}
              onClick={() => setTab(i)}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const next =
                  event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - i;
                setTab(next);
                document.getElementById(`joint-tab-${next}`)?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {live ? (
          <div className={styles.update}>
            <span>
              最后更新{" "}
              {lastUpdate ? (
                <time dateTime={new Date(lastUpdate * 1000).toISOString()}>
                  {new Date(lastUpdate * 1000).toLocaleTimeString("zh-CN", {
                    hour12: false,
                    timeZone: utc ? "UTC" : undefined,
                  })}
                  {utc ? " UTC" : ""}
                </time>
              ) : (
                "—"
              )}
            </span>
            <button
              onClick={tab === 0 ? onRefresh : motor.refresh}
              disabled={pending}
              type="button"
            >
              <RefreshCw size={14} />
              {pending ? "刷新中" : "刷新"}
            </button>
          </div>
        ) : (
          <span className={styles.source}>演示数据</span>
        )}
      </div>
      <div
        role="tabpanel"
        aria-labelledby="joint-tab-0"
        id="joint-panel-0"
        hidden={tab !== 0}
      >
        {tab === 0 && <FeedbackTable joints={joints} side={label} />}
      </div>
      <div
        role="tabpanel"
        aria-labelledby="joint-tab-1"
        id="joint-panel-1"
        hidden={tab !== 1}
      >
        {tab === 1 && (
          <>
            {motor.error && (
              <p className={styles.note} role="alert">
                {motor.error}
              </p>
            )}
            <MotorTable parameters={live ? motor.snapshot : sampleParameters} />
          </>
        )}
      </div>
    </details>
  );
}
