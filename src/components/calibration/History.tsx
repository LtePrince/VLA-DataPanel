/* eslint-disable @next/next/no-img-element -- 本地快照 */
import { useState, useEffect } from "react";
import {
  Search,
  RefreshCw,
  Download,
  ScanLine,
  Images,
  ChevronLeft,
  ChevronRight,
  Archive,
  CalendarDays,
  ArrowLeft,
  GalleryHorizontal,
} from "lucide-react";
import {
  images,
  degrees,
  names,
  download,
  labels,
  query,
  type Job,
} from "./model";
import { Cameras, Compare } from "./Media";
import s from "./Calibration.module.css";

const date = (job: Job) => job.started.slice(0, 10);
const clock = (job: Job) => job.started.slice(11, 19);
export function Review({ job, back }: { job: Job; back: () => void }) {
  const [idx, setIdx] = useState(0);
  const [compare, setCompare] = useState(false);
  const point = job.points[idx];
  return (
    <>
      <div className={"panel " + s.summary}>
        <div>
          <h2>
            {job.id}{" "}
            <small data-status={job.status}>{labels[job.status]}</small>
          </h2>
          <div className={s.note}>
            {date(job)} {clock(job)}　·　左臂　·　停留 {job.dwell.toFixed(1)}{" "}
            s　·　{job.message}
          </div>
        </div>
        <div className={s.row}>
          <button className={s.btn} onClick={back}>
            <ArrowLeft />
            返回列表
          </button>
          <a className={s.primary} href={download(job.id)} download>
            <Download />
            下载本轮 ZIP
          </a>
        </div>
      </div>
      {point ? (
        <div className={s.review}>
          <section className={"panel " + s.card}>
            <h2 className="panel-heading">
              <Images />
              点位记录 <small>{job.points.length} / 6 组</small>
            </h2>
            <div className={s.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>点位</th>
                    <th>最大偏差</th>
                    <th>接收时间差</th>
                    <th>有效深度</th>
                  </tr>
                </thead>
                <tbody>
                  {job.points.map((p, i) => (
                    <tr
                      key={p.pose}
                      className={s.selectable}
                      aria-selected={i === idx}
                      onClick={() => setIdx(i)}
                    >
                      <td>
                        <button className={s.row} onClick={() => setIdx(i)}>
                          <img src={images(job.id, p.pose) + "wrist"} alt="" />
                          {p.pose}
                        </button>
                      </td>
                      <td>{degrees(p.error_deg)}</td>
                      <td>{p.offset_ms.toFixed(1)} ms</td>
                      <td>{(p.valid_depth * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={s.note}>
              接收时间差按 X3 减 Gemini 计算。
              {job.demo && "演示记录使用历史样例图。"}
            </p>
          </section>
          <section className={"panel " + s.card}>
            <h2 className="panel-heading">
              <ScanLine />
              {point.pose} · {names[point.pose]}
              <small>第 {idx + 1} 个点</small>
            </h2>
            <Cameras pose={point.pose} job={job} />
            <div className={s.metrics}>
              <span>最大关节偏差</span>
              <b>
                J
                {point.delta.findIndex((v) => Math.abs(v) === point.error_deg) +
                  1}{" "}
                · {degrees(point.error_deg)}
              </b>
              <span>稳定时间</span>
              <b>{point.stable_s.toFixed(1)} s</b>
            </div>
            <button className={s.btn} onClick={() => setCompare(true)}>
              <GalleryHorizontal />
              对比参考图与七轴角度
            </button>
            {compare && (
              <Compare
                point={point}
                pose={point.pose}
                job={job}
                target={point.target}
                close={() => setCompare(false)}
              />
            )}
          </section>
        </div>
      ) : (
        <div className={"panel " + s.blank}>
          本轮结束前尚未保存点位。{job.message}
        </div>
      )}
    </>
  );
}

export function History({ last }: { last?: string }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [filter, setFilter] = useState("");
  const [day, setDay] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [rev, refresh] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, select] = useState<Job>();
  useEffect(() => {
    const ctrl = new AbortController();
    query<Job[]>("history", { signal: ctrl.signal })
      .then((r) => {
        if (!Array.isArray(r)) throw Error("记录格式异常");
        setJobs(r);
        setError("");
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [rev, last]);
  if (selected) return <Review job={selected} back={() => select(undefined)} />;
  const window = jobs.filter((j) => !day || date(j) === day);
  const shown = window.filter(
    (j) =>
      (!status || j.status === status) &&
      j.id.toLowerCase().includes(filter.toLowerCase().trim()),
  );
  const pages = Math.max(1, Math.ceil(shown.length / 8)),
    n = Math.min(page, pages - 1);
  return (
    <>
      <section className={"panel " + s.totals}>
        <div>
          <span>
            <Archive />
            {day ? "当日记录" : "全部记录"}
          </span>
          <b>{window.length}</b>
        </div>
        {(["completed", "stopped", "failed"] as const).map((k) => (
          <div key={k}>
            <span data-status={k}>●　{labels[k]}</span>
            <b>{window.filter((j) => j.status === k).length}</b>
          </div>
        ))}
        <div>
          <span>
            <Images />
            已保存点位
          </span>
          <b>
            {window.reduce((a, j) => a + j.points.length, 0)}{" "}
            <small>/ {window.length * 6}</small>
          </b>
        </div>
      </section>
      <section className={"panel " + s.list}>
        <header className={s.row}>
          <h2 className="panel-heading">
            <Archive />
            历史记录
          </h2>
          <label className={s.field}>
            <Search size={15} />
            <input
              type="search"
              aria-label="搜索记录编号"
              placeholder="搜索记录编号"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className={s.field}>
            <CalendarDays size={15} />
            <select
              aria-label="记录日期"
              value={day}
              onChange={(e) => {
                setDay(e.target.value);
                setPage(0);
              }}
            >
              <option value="">全部日期</option>
              {Array.from(new Set(jobs.map(date))).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <select
            className={s.field}
            aria-label="任务状态"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            <option value="">全部状态</option>
            {(["completed", "stopped", "failed"] as const).map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
          <button className={s.btn} onClick={() => refresh(rev + 1)}>
            <RefreshCw />
            刷新
          </button>
        </header>
        {error && <p role="alert">{error}</p>}
        <div className={s.tableWrap}>
          <table>
            <thead>
              <tr>
                {[
                  "开始时间 ↓",
                  "采集进度",
                  "每点停留",
                  "最大偏差",
                  "任务状态",
                  "结束情况",
                  "操作",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(n * 8, n * 8 + 8).map((j) => (
                <tr key={j.id}>
                  <td>
                    <strong>
                      {date(j)}　{clock(j)}
                    </strong>
                    <small>
                      {j.id}
                      {j.demo ? " · 演示" : ""}
                    </small>
                  </td>
                  <td>
                    <span className={s.bars}>
                      {Array.from({ length: 6 }, (_, i) => (
                        <i key={i} data-saved={i < j.points.length} />
                      ))}
                    </span>{" "}
                    {j.points.length}/6
                  </td>
                  <td>{j.dwell.toFixed(1)} s</td>
                  <td>
                    {j.points.length
                      ? degrees(Math.max(...j.points.map((p) => p.error_deg)))
                      : "—"}
                  </td>
                  <td>
                    <span data-status={j.status}>● {labels[j.status]}</span>
                  </td>
                  <td className={s.message}>{j.message}</td>
                  <td>
                    <div className={s.row}>
                      <button className={s.accent} onClick={() => select(j)}>
                        详情 ›
                      </button>
                      <a
                        className={s.icon}
                        aria-label={"下载 " + j.id}
                        href={download(j.id)}
                        download
                      >
                        <Download size={16} />
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!shown.length && !error && (
          <div className={s.blank}>
            {jobs.length
              ? "没有符合条件的记录"
              : "暂时没有标定记录，完成或停止一轮后可在此查看。"}
          </div>
        )}
        <footer className={s.row}>
          <span>共 {shown.length} 条记录</span>
          <button
            className={s.icon}
            aria-label="上一页"
            disabled={!n}
            onClick={() => setPage(n - 1)}
          >
            <ChevronLeft />
          </button>
          {n + 1} / {pages}
          <button
            className={s.icon}
            aria-label="下一页"
            disabled={n + 1 >= pages}
            onClick={() => setPage(n + 1)}
          >
            <ChevronRight />
          </button>
        </footer>
      </section>
    </>
  );
}
