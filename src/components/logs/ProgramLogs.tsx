"use client";

import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ChevronUp,
  Download,
  Pause,
  Play,
  Search,
  Terminal,
} from "lucide-react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { usePreference } from "@/components/settings/preferences";
import {
  classifyLogs,
  logLevels,
  sources,
  type LogEntry,
  type LogSource,
} from "@/lib/logs";
import { useProgramLogs } from "./useProgramLogs";
import styles from "./ProgramLogs.module.css";

function exportLogs(source: LogSource, rows: LogEntry[]) {
  const lines = rows.map(
    (row) => new Date(row.timestamp).toISOString() + "  " + row.message + "\n",
  );
  const url = URL.createObjectURL(
    new Blob(lines, { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.download = `vla-${source}.log`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type ViewerProps = {
  source: LogSource;
  changeSource: (source: LogSource) => void;
  reload: () => void;
};

function Viewer({ source, changeSource, reload }: ViewerProps) {
  const { page, paused, error, setPaused, loadingEarlier, loadEarlier } =
    useProgramLogs(source);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState({
    info: true,
    warning: true,
    error: true,
  });
  const utc = usePreference("time") === "utc";
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const earlier = useRef<string | null>(null);

  const date = useMemo(
    () =>
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: utc ? "UTC" : undefined,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        fractionalSecondDigits: 3,
      }),
    [utc],
  );

  const entries = useMemo(() => classifyLogs(page?.entries ?? []), [page]);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries.filter(
      ({ message, level }) =>
        shown[level] && message.toLowerCase().includes(query),
    );
  }, [entries, shown, search]);

  function jumpToLatest() {
    follow.current = true;
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }
  useLayoutEffect(() => {
    if (!list.current || loadingEarlier) return;
    if (earlier.current) {
      if (page?.entries[0]?.cursor !== earlier.current) {
        list.current.scrollTop = 0;
        follow.current = false;
      }
      earlier.current = null;
    } else if (follow.current) jumpToLatest();
  }, [visible, page, loadingEarlier]);

  return (
    <section className={`panel ${styles.viewer}`} aria-label="查看程序日志">
      <div className={styles.toolbar}>
        <div className="segmented" role="group" aria-label="日志来源">
          {(["datacenter", "datapanel"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={source === key}
              onClick={() => changeSource(key)}
            >
              {sources[key]}
            </button>
          ))}
        </div>
        <label className={styles.search}>
          <Search size={16} />
          <input
            type="search"
            aria-label="搜索日志"
            placeholder="搜索已加载的日志"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className={styles.levels} role="group" aria-label="显示日志级别">
          {logLevels.map((level) => (
            <label className={styles.toggle} key={level} data-level={level}>
              <input
                type="checkbox"
                checked={shown[level]}
                onChange={() =>
                  setShown((current) => ({
                    ...current,
                    [level]: !current[level],
                  }))
                }
              />
              {level.toUpperCase()}
            </label>
          ))}
        </div>
        <button
          className={styles.action}
          disabled={loadingEarlier || !page}
          onClick={() => {
            if (paused) jumpToLatest();
            setPaused(!paused);
          }}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
          {paused ? "继续刷新" : "暂停刷新"}
        </button>
        <button
          className={styles.export}
          aria-label="导出当前显示的日志"
          data-tooltip="导出当前显示的日志"
          disabled={!visible.length}
          onClick={() => exportLogs(source, visible)}
        >
          <Download size={17} />
        </button>
      </div>
      <div className={styles.meta}>
        <span
          className={styles.status}
          data-state={error ? "error" : paused || !page ? "off" : "live"}
        >
          {error
            ? "读取异常"
            : paused
              ? "已暂停"
              : page
                ? "实时更新"
                : "正在连接"}
        </span>
        <span className={styles.unit}>vla-{source}.service</span>
        <button
          className={styles.older}
          disabled={!page?.hasMore || loadingEarlier}
          onClick={() => {
            earlier.current = page?.entries[0]?.cursor ?? null;
            loadEarlier();
          }}
        >
          <ChevronUp size={15} />
          {loadingEarlier
            ? "加载中…"
            : page && !page.hasMore
              ? "已到最早"
              : "加载更早"}
        </button>
      </div>
      {error && (
        <div role="alert" className={styles.error}>
          {error}
          <button onClick={reload}>重新加载最新日志</button>
        </div>
      )}
      <div
        className={styles.list}
        tabIndex={0}
        role="region"
        aria-label="日志记录"
        ref={list}
        onScroll={(event) => {
          const node = event.currentTarget;
          follow.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 24;
        }}
      >
        {visible.length
          ? visible.map((row) => (
              <div
                className={styles.row}
                key={row.cursor}
                data-level={row.level}
              >
                <time dateTime={new Date(row.timestamp).toISOString()}>
                  {date.format(row.timestamp).replace(",", ".")}
                </time>
                <span>{row.message}</span>
              </div>
            ))
          : !error && (
              <div className={styles.empty}>
                <Terminal size={28} />
                {!page
                  ? "正在读取日志…"
                  : !logLevels.some((level) => shown[level])
                    ? "请选择要显示的日志级别"
                    : page.entries.length
                      ? "已加载的日志中没有匹配记录"
                      : "暂无服务日志"}
              </div>
            )}
      </div>
      <div className={styles.footer}>
        <span>
          {utc ? "UTC" : "本地时间"} · 显示 {visible.length} /{" "}
          {page?.entries.length ?? 0} 条
        </span>
        <button onClick={jumpToLatest}>
          <ArrowDownToLine size={15} />
          滚到底部
        </button>
      </div>
    </section>
  );
}

export function ProgramLogs() {
  const configured = useContext(LiveArmContext);
  const [source, setSource] = useState<LogSource>("datacenter");
  const [revision, setRevision] = useState(0);
  if (!configured)
    return (
      <div className={`panel ${styles.empty}`}>
        <Terminal size={30} />
        <h2 className="panel-heading">未配置 DataCenter</h2>
        <p>
          在运行服务的主机上配置 DataCenter 本机地址后，可查看两个程序的日志。
        </p>
      </div>
    );
  return (
    <Viewer
      key={source + revision}
      source={source}
      changeSource={setSource}
      reload={() => setRevision((n) => n + 1)}
    />
  );
}
