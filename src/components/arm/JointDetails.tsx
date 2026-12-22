import { ChevronDown } from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { asAngle, asLength, type ArmSample } from "./samples";
import type { Joint } from "./useArmFeedback";
import styles from "./ArmStatus.module.css";

export function JointTable({
  side,
  joints,
  live = false,
}: {
  side: string;
  joints: Joint[];
  live?: boolean;
}) {
  const radians = usePreference("angle") === "rad";
  const unit = radians ? "rad" : "°";
  function angle(value: number | null) {
    if (value === null) return "—";
    return radians ? value.toFixed(3) : ((value * 180) / Math.PI).toFixed(2);
  }

  return (
    <table aria-label={side + "关节反馈"}>
      <thead>
        <tr>
          <th>关节</th>
          <th>
            角度 <span>({unit})</span>
          </th>
          <th>
            速度 <span>({unit}/s)</span>
          </th>
          <th>
            {live ? "估算力矩" : "力矩"} <span>(N·m)</span>
          </th>
          {live && <th>使能</th>}
        </tr>
      </thead>
      <tbody>
        {joints.map((joint) => (
          <tr key={joint.index}>
            <th>J{joint.index}</th>
            <td>{angle(joint.position_rad)}</td>
            <td>{angle(joint.velocity_rad_s)}</td>
            <td>{joint.torque_nm?.toFixed(2) ?? "—"}</td>
            {live && (
              <td>
                {joint.enabled === null ? "—" : joint.enabled ? "开" : "关"}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function JointDetails({ arm }: { arm: ArmSample }) {
  const radians = usePreference("angle") === "rad";
  const metres = usePreference("length") === "m";
  const unit = radians ? "rad" : "°";
  const joints = arm.joints.角度.map((angle, i) => ({
    index: i + 1,
    position_rad: (angle * Math.PI) / 180,
    velocity_rad_s: (arm.joints.速度[i] * Math.PI) / 180,
    torque_nm: arm.joints.力矩[i],
    enabled: arm.enabled[i],
  }));

  return (
    <details className={styles.detail}>
      <summary>
        驱动与关节详情
        <ChevronDown size={16} />
      </summary>
      <JointTable side={arm.side} joints={joints} />
      <dl className={styles.more}>
        <div>
          <dt>末端位置 X / Y / Z ({metres ? "m" : "mm"})</dt>
          <dd>
            {arm.positions.map((value) => asLength(value, metres)).join(" / ")}
          </dd>
        </div>
        <div>
          <dt>末端姿态 Rx / Ry / Rz ({unit})</dt>
          <dd>
            {arm.rotations.map((value) => asAngle(value, radians)).join(" / ")}
          </dd>
        </div>
        {arm.lock && (
          <div>
            <dt>持锁主机</dt>
            <dd>{arm.lock.host}</dd>
          </div>
        )}
      </dl>
    </details>
  );
}
