import { ChevronDown } from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { asAngle, asLength, type ArmSample } from "./samples";
import styles from "./ArmStatus.module.css";

export function JointDetails({ arm }: { arm: ArmSample }) {
  const radians = usePreference("angle") === "rad";
  const metres = usePreference("length") === "m";
  const unit = radians ? "rad" : "°";
  return (
    <details className={styles.detail}>
      <summary>
        驱动与关节详情
        <ChevronDown size={16} />
      </summary>
      <table aria-label={arm.side + "关节反馈"}>
        <thead>
          <tr>
            <th>关节</th>
            <th>角度 ({unit})</th>
            <th>速度 ({unit}/s)</th>
            <th>力矩 (N·m)</th>
          </tr>
        </thead>
        <tbody>
          {arm.joints.角度.map((value, i) => (
            <tr key={i}>
              <th>J{i + 1}</th>
              <td>{asAngle(value, radians)}</td>
              <td>{asAngle(arm.joints.速度[i], radians)}</td>
              <td>{arm.joints.力矩[i].toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
