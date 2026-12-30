"use client";

import Link from "next/link";
import { useCalibrationJob } from "@/components/calibration/Provider";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Square, TriangleAlert, X } from "lucide-react";
import { Modal } from "@/components/collection/CollectorDialog";
import type { RecordingInfo } from "@/lib/recordings";
import { replayLabels, replayRestriction } from "@/lib/replay";
import { ReplayingSession, useReplay } from "./useReplay";
import styles from "./ReplayControls.module.css";
import common from "@/components/collection/Collector.module.css";

const ReplayContext = createContext<ReturnType<typeof useReplay> | null>(null);

// 切换页面不结束已受理的动作。控制条和停止入口一直保留到收到终态。
export function ReplayControls({
  inData,
  children,
}: {
  inData: boolean;
  children: ReactNode;
}) {
  const replay = useReplay(inData);
  return (
    <ReplayContext value={replay}>
      {(replay.observedJob ||
        replay.pending ||
        replay.commandError ||
        (replay.fromCollector && replay.readError)) && <ReplayBar />}
      <ReplayingSession
        value={replay.active ? (replay.data?.session_id ?? null) : null}
      >
        {children}
      </ReplayingSession>
    </ReplayContext>
  );
}

export function useCollectorReplay(replaying: boolean) {
  const { showCollectorReplay } = useContext(ReplayContext)!;
  useEffect(() => {
    if (!replaying) return;
    showCollectorReplay(true);
    return () => showCollectorReplay(false);
  }, [replaying, showCollectorReplay]);
}

function ReplayBar() {
  const {
    data,
    active,
    pending,
    commandError,
    readError,
    submit,
    dismiss,
    observedJob,
  } = useContext(ReplayContext)!;
  const stopping = pending === "stop" || data?.state === "stopping";
  const showJob = data && data.job_id !== null && data.job_id === observedJob;
  return (
    <aside className={styles.bar} aria-label="左臂回放控制">
      <div className={styles.body}>
        <div className={styles.line}>
          <strong role="status">
            左臂 ·{" "}
            {pending === "start"
              ? "正在提交回放"
              : showJob
                ? replayLabels[data.state]
                : "关节回放"}
          </strong>
          {showJob && (
            <>
              <Link href={"/data/" + data.session_id}>{data.session_id}</Link>
              {data.total > 0 && (
                <>
                  <progress
                    aria-label="左臂回放进度"
                    max={data.total}
                    value={data.sent}
                  />
                  <span>
                    {data.sent} / {data.total} 帧
                  </span>
                </>
              )}
            </>
          )}
        </div>
        {(commandError || readError || (showJob && data.error)) && (
          <p role="alert">
            {[commandError, readError, showJob && data.error]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {showJob && !active && <p>请确认左臂有支撑，夹爪可能仍在夹持。</p>}
      </div>
      {active && data?.job_id ? (
        <button
          className={styles.stop}
          disabled={!!pending || stopping}
          onClick={() => void submit("stop", data.job_id!)}
        >
          <Square size={12} fill="currentColor" />
          {stopping ? "正在停止" : "停止回放"}
        </button>
      ) : (
        !pending &&
        !readError && (
          <button aria-label="关闭回放提示" onClick={dismiss}>
            <X size={18} />
          </button>
        )
      )}
    </aside>
  );
}

export function ReplayButton({ record }: { record: RecordingInfo }) {
  const { data, active, pending, readError, submit } =
    useContext(ReplayContext)!;
  const blocked =
    (useCalibrationJob() && "请先停止左臂标定任务") ||
    replayRestriction(record) ||
    readError ||
    (!data
      ? "正在读取回放状态"
      : active
        ? "左臂回放任务尚未结束"
        : pending
          ? "正在提交"
          : "");
  return (
    <div>
      <dt>左臂关节回放</dt>
      <dd>
        {blocked ? (
          <button type="button" disabled data-tooltip={blocked}>
            Replay
          </button>
        ) : (
          <StartButton
            key={data?.job_id}
            record={record}
            onStart={() => void submit("start", record.session_id)}
          />
        )}
      </dd>
    </div>
  );
}

function StartButton({
  record,
  onStart,
}: {
  record: RecordingInfo;
  onStart: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={styles.start}
        onClick={() => setOpen(true)}
      >
        Replay
      </button>
      {open &&
        createPortal(
          <ConfirmReplay
            record={record}
            start={onStart}
            close={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}

function ConfirmReplay({
  record,
  start,
  close,
}: {
  record: RecordingInfo;
  start: () => void;
  close: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  return (
    <Modal title="左臂关节回放" onClose={close}>
      <p>{record.session_id}</p>
      <div className={common.target}>
        <strong>实机左臂和夹爪 · 50 Hz · {record.samples} 帧</strong>
        <span>
          先张开左夹爪，低速移到首帧姿态，再逐帧发送七轴目标，按记录控制左爪（0
          夹取、1 张开）。不向右臂发送指令。
        </span>
      </div>
      <p className={common.warning}>
        <TriangleAlert size={14} /> 不自动避障。完成或停止后不回
        HOME，左臂可能下坠。夹爪不会自动松开，已发动作可能继续。
      </p>
      <p>关闭页面不会停止回放。需要中止时请点击顶部的「停止回放」。</p>
      <label className={common.check}>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        已停止其他控制，左爪空载，左臂有支撑，移到首帧及完整回放路径均无人、无障碍，现场可立即急停
      </label>
      <footer className={common.footer}>
        <button type="button" onClick={close}>
          取消
        </button>
        <button
          type="button"
          className={common.primary}
          disabled={!confirmed}
          onClick={start}
        >
          确认回放
        </button>
      </footer>
    </Modal>
  );
}
