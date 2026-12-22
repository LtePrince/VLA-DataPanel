"use client";

import { ChevronRight, ListOrdered, PackageOpen } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { versions, type ModelVersion } from "@/lib/samples/versions";
import styles from "./InferenceSample.module.css";

const stages = [
  { name: "接近", grip: "张开", action: "夹爪张开，移到纸盒正上方。" },
  { name: "抓取", grip: "合拢", action: "夹爪下降，从两侧夹住纸盒。" },
  { name: "提起", grip: "保持夹紧", action: "提起纸盒，越过货框边缘。" },
  { name: "移送", grip: "保持夹紧", action: "将纸盒移至打包箱上方。" },
  {
    name: "松开",
    grip: "张开",
    action: "降低纸盒，张开夹爪，将纸盒放入打包箱。",
  },
];

// 五个动作阶段的离线示例值，单位为毫米。
const samples = {
  "vla-1.4": { height: [185, 52, 241, 264, 124], width: [78, 40, 40, 40, 72] },
  "act-2.1": { height: [192, 56, 228, 263, 142], width: [76, 41, 40, 40, 74] },
  "vla-1.3": { height: [181, 58, 216, 248, 136], width: [72, 42, 41, 41, 76] },
  "act-2.0": { height: [213, 63, 234, 226, 153], width: [81, 44, 42, 42, 70] },
  "vla-1.2": { height: [188, 66, 212, 231, 164], width: [80, 44, 43, 43, 74] },
} satisfies Record<ModelVersion["id"], { height: number[]; width: number[] }>;

export function InferenceSample() {
  const params = useSearchParams();
  const active =
    versions.find((item) => item.id === params.get("model")) ?? versions[0];
  const [step, setStep] = useState(0);
  const sample = samples[active.id];
  const stage = stages[step];

  return (
    <div className={styles.layout}>
      <section className={`panel ${styles.task}`}>
        <div>
          <h2 className="panel-heading">
            <PackageOpen size={19} />
            离线推理样例
          </h2>
          <p>抓取货框中的纸盒，放入打包箱。</p>
        </div>
        <label>
          模型版本
          <select
            value={active.id}
            onChange={(event) => {
              window.history.replaceState(
                null,
                "",
                `?model=${event.target.value}`,
              );
            }}
          >
            {versions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.family}-Pick {item.version}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="panel">
        <h2 className="panel-heading">
          <ListOrdered size={19} />
          动作步骤
        </h2>
        <div className={styles.stages} role="group" aria-label="动作阶段">
          {stages.map(({ name }, index) => (
            <button
              key={name}
              aria-pressed={step === index}
              onClick={() => setStep(index)}
            >
              <span aria-hidden="true">0{index + 1}</span>
              {name}
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      </section>

      <section className={`panel ${styles.detail}`} aria-live="polite">
        <h2>
          <span>第 {step + 1} 步</span>
          {stage.name}
        </h2>
        <p>{stage.action}</p>
        <dl>
          <div>
            <dt>夹爪状态</dt>
            <dd>{stage.grip}</dd>
          </div>
          <div>
            <dt>夹爪开度</dt>
            <dd>
              <strong>{sample.width[step]}</strong> mm
            </dd>
          </div>
          <div>
            <dt>机械臂末端高度</dt>
            <dd>
              <strong>{sample.height[step]}</strong> mm
            </dd>
          </div>
        </dl>
        <p className={styles.note}>预设样例，未运行模型或连接机械臂。</p>
      </section>
    </div>
  );
}
