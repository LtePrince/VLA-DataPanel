"use client";

import { useState } from "react";
import {
  CircleHelp,
  LockKeyhole,
  LockKeyholeOpen,
  Cpu,
  Radio,
} from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { asLength, samples, type ArmSample } from "./samples";
import { JointDetails } from "./JointDetails";
import styles from "./ArmStatus.module.css";

function ArmHeader({
  arm,
  onChange,
}: {
  arm: ArmSample;
  onChange: (arm: ArmSample) => void;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.title}>
        <h1>机械臂状态</h1>
        <span className={styles.health}>{arm.armStatus}</span>
      </div>
      <div className={styles.identity} aria-live="polite" aria-atomic="true">
        <strong>{arm.name}</strong>
        <span>{arm.channel}</span>
        <span>固件 v{arm.firmware}</span>
      </div>
      <div
        className={styles.switcher}
        role="group"
        aria-label="切换查看的机械臂"
      >
        {samples.map((item) => (
          <button
            key={item.name}
            type="button"
            aria-pressed={arm === item}
            aria-controls="arm-readings"
            onClick={() => onChange(item)}
          >
            {item.side}
          </button>
        ))}
      </div>
    </header>
  );
}

function ControlSummary({ arm }: { arm: ArmSample }) {
  const metres = usePreference("length") === "m";
  const Lock = arm.lock ? LockKeyhole : LockKeyholeOpen;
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
          <dd className={arm.lock ? styles.occupied : styles.free}>
            <Lock size={21} />
            {arm.lock ? "已占用" : "空闲"}
          </dd>
        </div>
        <div>
          <dt>控制模式</dt>
          <dd>{arm.controlMode}</dd>
        </div>
        <div>
          <dt>运动模式</dt>
          <dd>{arm.modeFeedback}</dd>
        </div>
        <div>
          <dt>夹爪开度</dt>
          <dd>
            {asLength(arm.opening, metres)} <small>{metres ? "m" : "mm"}</small>
          </dd>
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

export function ArmStatus() {
  const [arm, setArm] = useState(samples[0]);
  return (
    <>
      <ArmHeader arm={arm} onChange={setArm} />
      <section
        className={`panel ${styles.status}`}
        id="arm-readings"
        aria-label={arm.side + "状态"}
      >
        <ControlSummary arm={arm} />
        <DriverReadings arm={arm} />
        <JointDetails arm={arm} />
      </section>
    </>
  );
}
