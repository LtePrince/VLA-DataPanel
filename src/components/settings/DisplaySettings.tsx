"use client";

import { useState } from "react";
import { Monitor, Ruler, RotateCcw } from "lucide-react";
import {
  choices,
  savePreference,
  usePreference,
  type Preference,
} from "./preferences";
import styles from "./DisplaySettings.module.css";

const titles = {
  angle: "角度与关节速度",
  length: "末端位置与夹爪开度",
  time: "时区",
  sky: "星空背景",
};

function Option({
  name,
  onChange,
}: {
  name: Preference;
  onChange: (key: Preference, value: string) => void;
}) {
  const current = usePreference(name);
  return (
    <div className={styles.option}>
      <span>{titles[name]}</span>
      <div className="segmented" role="group" aria-label={titles[name]}>
        {Object.entries(choices[name]).map(([value, label]) => (
          <button
            key={label}
            aria-pressed={current === value}
            onClick={() => onChange(name, value)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DisplaySettings() {
  const [message, setMessage] = useState("");
  const change = (key: Preference, value: string) => {
    const success = savePreference(key, value);
    setMessage(success ? "已保存" : "浏览器未允许保存设置");
  };
  return (
    <div className={styles.settings}>
      <section className={`panel ${styles.card}`}>
        <h2 className="panel-heading">
          <Ruler size={19} />
          机械臂显示单位
        </h2>
        <Option name="angle" onChange={change} />
        <Option name="length" onChange={change} />
      </section>
      <section className={`panel ${styles.card}`}>
        <h2 className="panel-heading">
          <Monitor size={19} />
          工作台显示
        </h2>
        <Option name="time" onChange={change} />
        <Option name="sky" onChange={change} />
      </section>
      <div className={styles.footer}>
        <p>以上显示偏好仅保存在当前浏览器。</p>
        <span role="status">{message}</span>
        <button
          onClick={() => {
            const saved = (Object.keys(choices) as Preference[]).every((key) =>
              savePreference(key),
            );
            setMessage(saved ? "已恢复默认设置" : "浏览器未允许保存设置");
          }}
        >
          <RotateCcw size={15} />
          恢复默认设置
        </button>
      </div>
    </div>
  );
}
