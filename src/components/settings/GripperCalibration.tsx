"use client";

import { useState } from "react";
import { useCalibrationJob } from "@/components/calibration/Provider";
import {
  Gauge,
  Info,
  Play,
  RulerDimensionLine,
  Save,
  Square,
  TriangleAlert,
} from "lucide-react";
import { Modal } from "@/components/collection/CollectorDialog";
import {
  type Calibration,
  type CalibrationStart,
  type CalibrationValues,
  type SpeedResult,
  phaseText,
  running,
} from "@/lib/gripperCalibration";
import { useCalibration } from "./useCalibration";
import common from "@/components/collection/Collector.module.css";
import styles from "./GripperCalibration.module.css";

const rows: [string, (v: CalibrationValues) => number | undefined][] = [
  ["全闭位置", (v) => v.closed_count],
  ["全开位置", (v) => v.open_count],
  ["有效行程", (v) => v.open_count - v.closed_count],
  ["张开目标", (v) => v.target_open_count],
  ["夹持目标", (v) => v.grip_count],
  ["零点偏移", (v) => v.offset_raw],
];

function SettingsSummary({ data }: { data: Calibration }) {
  const { current, speed, target_close_s } = data;
  const target = current?.target_open_mm;
  return (
    <>
      {(target != null || speed != null) && (
        <dl className={styles.metrics} aria-label="开合参数">
          {target != null && (
            <div>
              <dt>张开目标</dt>
              <dd className={styles.target}>
                {target} <small>mm</small>
              </dd>
            </div>
          )}
          {speed != null && (
            <div title="舵机速度上限寄存器（speed）设定值">
              <dt>开合速度设定</dt>
              <dd>{speed}</dd>
            </div>
          )}
          {speed != null && target_close_s != null && (
            <div>
              <dt>目标闭合耗时</dt>
              <dd>
                {target_close_s} <small>s</small>
              </dd>
            </div>
          )}
        </dl>
      )}
      {current && (
        <div className={styles.range}>
          <span>
            {target == null ? "最大开度 " : "机械量程 0–"}
            {current.open_mm} mm
          </span>
          {target != null && current.open_mm > 0 && (
            <span className={styles.ruler} aria-hidden="true">
              <span style={{ width: `${(target / current.open_mm) * 100}%` }} />
            </span>
          )}
        </div>
      )}
    </>
  );
}

function Values({
  current,
  result,
}: {
  current: CalibrationValues | null;
  result: CalibrationValues | null;
}) {
  return (
    <table className={styles.values} aria-label="左夹爪标定参数">
      <thead>
        <tr>
          <th scope="col">标定参数（格）</th>
          <th scope="col">当前值</th>
          <th scope="col">新标定值</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{current ? (value(current) ?? "—") : "—"}</td>
            <td
              data-changed={
                !!result && (!current || value(result) !== value(current))
              }
            >
              {result ? (value(result) ?? "—") : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SpeedReport({
  result,
  targetCloseS,
}: {
  result: SpeedResult;
  targetCloseS?: number;
}) {
  const readings = [
    ["闭合行程", `${result.distance_mm.toFixed(1)} mm`],
    ["实测闭合耗时", `${result.elapsed_s.toFixed(3)} s`],
    [
      "目标闭合耗时",
      targetCloseS == null ? "—" : `${targetCloseS.toFixed(3)} s`,
    ],
    ["实测平均速度", `${result.measured_mm_s.toFixed(1)} mm/s`],
    ["结束负载", `${(result.end_load / 10).toFixed(1)}%`],
    ["开合速度设定", `${result.old_speed} → ${result.new_speed}`],
  ];
  return (
    <dl className={styles.report} aria-label="速度校正结果">
      {readings.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConfirmStart({
  speed,
  onClose,
  onStart,
}: {
  speed?: Calibration;
  onClose: () => void;
  onStart: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <Modal
      title={speed ? "左夹爪 · 速度校正" : "左夹爪 · 自动标定"}
      onClose={onClose}
    >
      {speed ? (
        <>
          <p>
            左夹爪会张开至 {speed.current?.target_open_mm} mm，再闭合计时。
            接近全闭且负载首次达到 20% 时结束计时，随后失能。
          </p>
          <p>
            目标闭合耗时为 {speed.target_close_s}{" "}
            s，按实测耗时与目标耗时之比校正一次。
            自动保存开合共用的速度设定。加速度不变，不自动复测或重试。
          </p>
        </>
      ) : (
        <p>
          左夹爪将自动闭合，再张开寻找两端，结束后失能。标定完成后，可先对比结果再保存。
        </p>
      )}
      <p className={common.warning}>
        <TriangleAlert size={14} aria-hidden="true" />{" "}
        夹爪会实际运动，请将手和物品移出开合范围。离开页面不会停止任务。
      </p>
      <label className={common.check}>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        已确认夹爪空载、全行程无遮挡，卸力时无物品掉落
      </label>
      <footer className={common.footer}>
        <button type="button" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className={common.primary}
          disabled={!confirmed}
          onClick={onStart}
        >
          {speed ? "确认校正" : "确认标定"}
        </button>
      </footer>
    </Modal>
  );
}

export function GripperCalibration() {
  const {
    live,
    data,
    readError,
    commandError,
    pending,
    submit,
    stopRequested,
  } = useCalibration();
  const [confirm, setConfirm] = useState<CalibrationStart | null>(null);
  const active = running(data?.state);
  const ready = data?.state === "ready";
  const poseJob = useCalibrationJob();
  const blocked =
    !!poseJob || !data || !!pending || !!readError || !!data.blocked_reason;
  const canStart = !blocked && !active && !ready && !!data.current;
  const canSpeed =
    canStart &&
    data.speed != null &&
    data.current?.target_open_mm != null &&
    data.target_close_s != null &&
    data.speed_blocked_reason === null;
  // 现场条件失效后需要重新确认，不能复用原勾选。
  if (confirm && (!canStart || (confirm === "speed" && !canSpeed)))
    setConfirm(null);
  const status = !live
    ? "演示模式"
    : readError
      ? "状态未知"
      : active && stopRequested
        ? "正在停止"
        : data
          ? phaseText(data)
          : "读取中…";
  const error = data?.error || commandError;
  return (
    <section
      className={`panel ${styles.card}`}
      aria-labelledby="calibration-heading"
    >
      <div className={styles.info}>
        <header>
          <h2 className="panel-heading" id="calibration-heading">
            <RulerDimensionLine size={19} aria-hidden="true" /> 左夹爪标定
          </h2>
          <span
            role="status"
            className={styles.phase}
            data-active={active || ready}
            data-warn={!!readError || data?.state === "failed"}
          >
            {status}
          </span>
          <div className={styles.device}>
            ST3215
            {data?.servo_id != null && <span>舵机 ID {data.servo_id}</span>}
          </div>
        </header>
        {data && <SettingsSummary data={data} />}
        {!live && <p>演示模式未连接 DataCenter，无法操作左夹爪。</p>}
        {live && !active && !ready && data?.state !== "saved" && (
          <p className={styles.hint}>
            <Info size={15} aria-hidden="true" />
            自动测量开合端点，夹持目标为全闭点减 100 格。
          </p>
        )}
        {active && (
          <p className={styles.warning}>请远离夹爪。离开页面不会停止任务。</p>
        )}
        {ready && (
          <p>请核对新旧参数。保存后，下次回 HOME 或跟随将使用新配置。</p>
        )}
        {data?.state === "saved" && (
          <p>
            {data.kind === "speed"
              ? "开合速度已自动保存。实测值来自校正前，本次未复测新设定。"
              : "标定结果已保存到 DataCenter，下次回 HOME 或跟随时生效。"}
          </p>
        )}
        {canStart && !canSpeed && (
          <p className={styles.warning}>
            {data.speed_blocked_reason ||
              "当前配置或服务版本不支持按闭合耗时校正。"}
          </p>
        )}
        {(error || readError || data?.blocked_reason) && (
          <div role="alert" className={styles.warning}>
            {error && <p>{error}</p>}
            {readError && <p>{readError}</p>}
            {data?.blocked_reason && <p>{data.blocked_reason}</p>}
          </div>
        )}
        <div
          key={active ? "running" : ready ? "preview" : "start"}
          className={`${common.footer} ${styles.actions}`}
        >
          {active ? (
            <button
              type="button"
              className={styles.stop}
              disabled={!!pending || stopRequested}
              onClick={() => submit("cancel")}
            >
              <Square size={15} aria-hidden="true" />
              {stopRequested || pending === "cancel"
                ? "已请求停止"
                : data?.kind === "speed"
                  ? "停止校正"
                  : "停止标定"}
            </button>
          ) : ready ? (
            <>
              <button
                type="button"
                disabled={!!pending || !!readError}
                onClick={() => submit("discard")}
              >
                {pending === "discard" ? "放弃中…" : "放弃结果"}
              </button>
              <button
                type="button"
                className={common.primary}
                disabled={blocked}
                onClick={() => submit("save")}
              >
                <Save size={15} aria-hidden="true" />
                {pending === "save" ? "保存中…" : "保存标定结果"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={common.primary}
                aria-haspopup="dialog"
                disabled={!canStart}
                onClick={() => setConfirm("start")}
              >
                <Play size={15} aria-hidden="true" />
                {pending === "start" ? "正在启动…" : "开始自动标定"}
              </button>
              <button
                type="button"
                aria-haspopup="dialog"
                disabled={!canSpeed}
                onClick={() => setConfirm("speed")}
              >
                <Gauge size={15} aria-hidden="true" />
                {pending === "speed" ? "正在启动…" : "速度校正"}
              </button>
            </>
          )}
        </div>
      </div>
      {live && (
        <Values current={data?.current ?? null} result={data?.result ?? null} />
      )}
      {data?.speed_result && (
        <SpeedReport
          result={data.speed_result}
          targetCloseS={data.target_close_s}
        />
      )}
      {confirm && canStart && (
        <ConfirmStart
          key={`${data.current?.target_open_mm}-${data.target_close_s}-${data.speed}`}
          speed={confirm === "speed" ? data : undefined}
          onClose={() => setConfirm(null)}
          onStart={() => {
            setConfirm(null);
            void submit(confirm);
          }}
        />
      )}
    </section>
  );
}
