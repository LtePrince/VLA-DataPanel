"use client";
import { useState } from "react";
import {
  History as Clock,
  Video,
  VideoOff,
  ScanLine,
  SlidersHorizontal,
  Check,
  Play,
  Square,
  RotateCcw,
  CheckCircle2,
  CircleAlert,
  ListChecks,
  Images,
  Plus,
  Minus,
  Download,
  LockKeyhole,
} from "lucide-react";
import { Modal } from "@/components/collection/CollectorDialog";
import { usePoseCalibration } from "./Provider";
import {
  order,
  names,
  degrees,
  download,
  phases,
  labels,
  type Job,
  type Pose,
  type Snapshot,
} from "./model";
import { Compare, Cameras, Reference } from "./Media";
import { History, Review } from "./History";
import s from "./Calibration.module.css";

function Steps({ job }: { job?: Job | null }) {
  const current = !job
    ? 0
    : job.status === "completed"
      ? 5
      : {
          checking: 0,
          closing: 1,
          moving: 2,
          settling: 2,
          capturing: 2,
          homing: 3,
          opening: 4,
        }[job.phase];
  return (
    <ol className={"panel " + s.steps} aria-label="标定流程">
      {["启动检查", "自动闭爪", "六点采集", "回 HOME", "自动张爪", "完成"].map(
        (label, i) => (
          <li
            key={i}
            data-current={i === current}
            data-done={i < current || current === 5}
          >
            <span>
              {i < current || current === 5 ? <Check size={15} /> : i + 1}
            </span>
            {label}
          </li>
        ),
      )}
    </ol>
  );
}
function Confirm({
  home,
  checks,
  demo,
  close,
  start,
  pending,
  dwell,
}: {
  home: boolean;
  checks: NonNullable<Snapshot["checks"]>;
  demo: boolean;
  close: () => void;
  start: () => void;
  pending: boolean;
  dwell: number;
}) {
  const [safe, confirm] = useState(false);
  return (
    <Modal
      title={home ? "确认左臂回 HOME" : "确认开始标定"}
      onClose={close}
      locked={pending}
    >
      <div className={s.confirm}>
        <strong>
          {demo ? "本地演示 · 不控制真实设备" : "现场模式 · 将驱动真实左臂"}
        </strong>
        <p>
          {home
            ? "左臂将经配置的途经点回到 HOME。夹爪保持原状，归位后不会自动开始标定。"
            : "左爪自动闭合，依次经过 P1 → P3 → P2 → P4 → P5 → P6。每点在 ±1° 内稳定 " +
              dwell.toFixed(1) +
              " 秒后拍照，P6 直接回 HOME，归位后张爪。"}
        </p>
        {home && (
          <>
            <p>途经点 · {checks.via.map((a) => a + "°").join("　")}</p>
            <p>HOME · {checks.home.map((a) => a + "°").join("　")}</p>
          </>
        )}
        <p>右臂不参与。切换页面不会停止任务，停止后不会自动回位。</p>
        {!demo && (
          <label>
            <input
              type="checkbox"
              checked={safe}
              onChange={(e) => confirm(e.target.checked)}
            />{" "}
            已确认夹爪空载，整段路径与周围环境安全，其他控制已停止，急停可用。
          </label>
        )}
        <div className={s.actions}>
          <button className={s.btn} onClick={close} disabled={pending}>
            取消
          </button>
          <button
            className={s.primary}
            disabled={pending || (!demo && !safe)}
            onClick={start}
          >
            {home ? "确认归位" : "确认开始"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Ready({
  data,
  dwell,
  change,
}: {
  data: Snapshot;
  dwell: number;
  change: (n: number) => void;
}) {
  const [dialog, show] = useState<{ home: boolean; revision: string }>();
  const { pending, send, unavailable } = usePoseCalibration();
  const c = data.checks;
  if (!c) return <div className={s.blank}>检查设备状态…</div>;
  const start = async () => {
    if (!dialog || c.revision !== dialog.revision) return;
    await send(dialog.home ? "home" : "auto", dwell, dialog.revision);
    show(undefined);
  };
  const rows: [string, string, boolean][] = [
    [
      "左臂位置",
      c.at_home ? "HOME 附近" : c.home_reason || "未归位",
      c.at_home,
    ],
    ["左夹爪", c.grip ? "已配置" : "未就绪", c.grip],
    ["X3 腕部相机", c.preview.wrist ? "在线" : "未就绪", c.preview.wrist],
    [
      "Gemini 彩色与深度",
      c.preview.gemini ? "在线" : "未就绪",
      c.preview.gemini,
    ],
  ];
  return (
    <>
      <h2 className="panel-heading">
        <SlidersHorizontal />
        标定设置
      </h2>
      <div className={s.line}>
        控制对象 <b>左臂（从臂）</b>
      </div>
      <div className={s.line}>
        每点停留{" "}
        <div className={s.adjust}>
          <button
            disabled={dwell <= 1}
            aria-label="减少停留时间"
            onClick={() => change(dwell - 0.5)}
          >
            <Minus />
          </button>
          <output>{dwell.toFixed(1)} s</output>
          <button
            disabled={dwell >= 15}
            aria-label="增加停留时间"
            onClick={() => change(dwell + 0.5)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div className={s.line}>
        到位容差<b>每轴 ±{data.tolerance}°</b>
      </div>
      <div className={s.line}>
        稳定期每轴波动<b>≤ {data.span}°</b>
      </div>
      <hr />
      <h2 className="panel-heading">
        <ListChecks />
        启动检查
      </h2>
      {rows.map(([label, value, ok]) => (
        <div key={label} className={s.line}>
          <span>{label}</span>
          <span className={ok ? s.good : s.warn}>
            {ok ? <CheckCircle2 /> : <CircleAlert />}
            {value}
          </span>
        </div>
      ))}
      <div className={s.bottom}>
        <p className={s.note}>
          {c.reason || "启动后左爪会自动闭合，请确认空爪并清空运动范围。"}
        </p>
        <button
          className={s.btn}
          title={c.home_reason || "仅左臂归位，不操作夹爪"}
          disabled={pending || !!c.home_reason || unavailable}
          onClick={() => show({ home: true, revision: c.revision })}
        >
          <RotateCcw />
          左臂回 HOME
        </button>
        <button
          className={s.primary}
          disabled={pending || !!c.reason || unavailable}
          onClick={() => show({ home: false, revision: c.revision })}
        >
          <Play fill="currentColor" />
          开始标定
        </button>
      </div>
      {dialog &&
        !unavailable &&
        dialog.revision === c.revision &&
        !(dialog.home ? c.home_reason : c.reason) && (
          <Confirm
            demo={data.demo}
            home={dialog.home}
            checks={c}
            dwell={dwell}
            close={() => show(undefined)}
            start={() => void start()}
            pending={pending}
          />
        )}
    </>
  );
}
function Running({ job }: { job: Job }) {
  const { pending, send } = usePoseCalibration();
  const home = job.kind === "home";
  const pose = job.pose;
  return (
    <>
      <h2 className="panel-heading">
        <ScanLine />
        {home ? "独立归位" : "当前姿态"}
        {pose && <small>第 {order.indexOf(pose) + 1} 个点 / 共 6 个</small>}
      </h2>
      <div className={s.pose}>
        {pose || phases[job.phase]} <span>{pose && names[pose]}</span>
      </div>
      {pose && (
        <>
          <div className={s.line}>
            {phases[job.phase]}{" "}
            <b className={s.accent}>
              {job.remaining != null ? job.remaining.toFixed(1) + " s" : "—"}
            </b>
          </div>
          <progress
            max={job.dwell}
            value={job.dwell - (job.remaining ?? job.dwell)}
          />
        </>
      )}
      <hr />
      <h2 className="panel-heading">
        <ListChecks />
        运行状态
      </h2>
      <div className={s.line}>
        左夹爪
        <b>
          {{
            open: "已张开",
            closed: "已闭合",
            closing: "闭合中",
            opening: "张开中",
          }[job.grip] ?? "保持原状"}
        </b>
      </div>
      {!home && (
        <>
          <div className={s.line}>
            最大关节偏差
            <b>
              {job.axis && "J" + job.axis + " · "}
              {degrees(job.error_deg)}
            </b>
          </div>
          <div className={s.line}>
            稳定期波动<b>{degrees(job.span_deg)}</b>
          </div>
          <div className={s.line}>
            每点停留<b>{job.dwell.toFixed(1)} s</b>
          </div>
          <div className={s.line}>
            已保存<b>{job.points.length} / 6 组</b>
          </div>
        </>
      )}
      <div className={s.bottom}>
        <p className={s.note}>停止后保留已存数据，不自动回位或张爪。</p>
        <button
          className={s.stop}
          disabled={pending}
          onClick={() => void send("stop")}
        >
          <Square fill="currentColor" />
          停止{home ? "归位" : "标定"}
        </button>
      </div>
    </>
  );
}

export function Calibration() {
  const { data, pending, error, unavailable, send } = usePoseCalibration();
  const [history, tab] = useState(false);
  const [detail, show] = useState<Job>();
  const [dwell, setDwell] = useState(3);
  const [pose, view] = useState<Pose>();
  const job = data?.job;
  const active = !!data?.active;
  const auto = job?.kind === "auto" ? job : undefined;
  const preview = data?.checks?.preview;
  const current = data?.preview_pose ?? job?.pose ?? "P4";
  const point = auto?.points.find((p) => p.pose === pose);
  return (
    <div className={s.workspace}>
      <header className={s.title}>
        <h1>标定采集</h1>
        <div className={s.tabs}>
          <button
            aria-pressed={!history}
            onClick={() => {
              tab(false);
              show(undefined);
            }}
          >
            <ScanLine />
            自动标定
          </button>
          <button
            disabled={!data}
            aria-pressed={history}
            onClick={() => {
              tab(true);
              show(undefined);
            }}
          >
            <Clock />
            历史记录
          </button>
        </div>
        <div className={s.row}>
          {active && job ? (
            <>
              <span className={s.accent}>
                <LockKeyhole size={15} /> 左臂控制中
              </span>
              {history && (
                <button
                  className={s.stop}
                  disabled={pending}
                  onClick={() => void send("stop")}
                >
                  停止{job.kind === "home" ? "归位" : "标定"}
                </button>
              )}
            </>
          ) : (
            !history &&
            preview && (
              <button
                className={s.btn}
                disabled={pending || unavailable}
                onClick={() =>
                  void send(preview.user_on ? "preview_off" : "preview_on")
                }
              >
                {preview.user_on ? <VideoOff /> : <Video />}
                {preview.user_on ? "关闭预览" : "开启预览"}
              </button>
            )
          )}
        </div>
      </header>
      {error && (
        <div role="alert" className={s.notice}>
          {error}
        </div>
      )}
      {history ? (
        detail ? (
          <Review job={detail} back={() => show(undefined)} />
        ) : (
          <History last={String(job?.id) + String(job?.status)} />
        )
      ) : !data ? (
        !error && <div className={s.blank}>正在读取标定条件…</div>
      ) : (
        <>
          {!active && job && (
            <div className={"panel " + s.result} data-status={job.status}>
              <b>
                {labels[job.status]}　
                {job.kind === "auto" && job.points.length + "/6"}
              </b>
              <span>{job.message}</span>
              {auto && (
                <>
                  <button
                    className={s.btn}
                    onClick={() => {
                      show(auto);
                      tab(true);
                    }}
                  >
                    <Images />
                    查看本轮
                  </button>
                  <a
                    className={s.icon}
                    href={download(auto.id)}
                    download
                    aria-label="下载本轮 ZIP"
                  >
                    <Download size={17} />
                  </a>
                </>
              )}
            </div>
          )}
          {active && job?.kind === "home" ? (
            <div className={"panel " + s.result}>
              左臂独立归位　·　当前位置 → 途经点 → HOME　·　夹爪保持原状
            </div>
          ) : (
            <Steps
              job={active ? auto : auto?.status === "completed" ? auto : null}
            />
          )}
          <div className={s.grid}>
            <section className={"panel " + s.controls}>
              {active && job ? (
                <Running job={job} />
              ) : (
                <Ready
                  key={JSON.stringify([
                    data.checks?.revision,
                    data.checks?.reason,
                    data.checks?.home_reason,
                    unavailable,
                  ])}
                  data={data}
                  dwell={dwell}
                  change={setDwell}
                />
              )}
            </section>
            <Cameras
              preview
              demo={data.demo}
              pose={current}
              online={active || !!(preview?.wrist || preview?.gemini)}
            />
          </div>
          <section className={"panel " + s.sequence}>
            <h2 className="panel-heading">
              <Images />
              采集顺序{" "}
              <small>
                {data.demo && "演示样例　·　"}已保存 {auto?.points.length || 0}{" "}
                / 6 组
              </small>
            </h2>
            <div>
              {order.map((p) => {
                const saved = auto?.points.some((t) => t.pose === p);
                const now = active && p === job?.pose;
                return (
                  <button
                    key={p}
                    data-current={now}
                    data-saved={!!saved}
                    onClick={() => view(p)}
                  >
                    <Reference pose={p} />
                    <span>
                      <b>{p}</b>
                      <small>
                        {saved
                          ? "已保存"
                          : now
                            ? phases[job.phase]
                            : active
                              ? "待采集"
                              : "参考图"}
                      </small>
                    </span>
                    {saved && <Check size={14} />}
                  </button>
                );
              })}
            </div>
          </section>
          {pose && (
            <Compare
              pose={pose}
              target={data.targets[pose]}
              job={auto}
              point={point}
              close={() => view(undefined)}
            />
          )}
        </>
      )}
    </div>
  );
}
