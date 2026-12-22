import { ChevronDown } from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import type { Joint } from "./useArmFeedback";
import styles from "./ArmStatus.module.css";

function JointTable({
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

export function JointDetails({
  joints,
  side,
  live,
}: {
  joints: Joint[];
  side: string;
  live: boolean;
}) {
  return (
    <details className={`panel ${styles.detail}`} open={live}>
      <summary>
        驱动与关节详情
        <ChevronDown size={16} />
      </summary>
      <JointTable side={side} joints={joints} live={live} />
    </details>
  );
}
