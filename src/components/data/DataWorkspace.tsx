"use client";

import { useContext, useMemo, useState } from "react";
import { Download, ListChecks, RefreshCw, Trash2 } from "lucide-react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { usePreference } from "@/components/settings/preferences";
import { recordingApi } from "@/lib/api/routes";
import { BatchExplorer } from "./BatchExplorer";
import { DeleteDialog } from "./DeleteDialog";
import { RecordingOverview } from "./RecordingOverview";
import { RecordingTable } from "./RecordingTable";
import { statusLabels, type DisplayRow } from "./recordingDisplay";
import { useRecordings } from "./useRecordings";
import styles from "./DataWorkspace.module.css";

function RecordingExplorer() {
  const api = useRecordings();
  const utc = usePreference("time") === "utc";
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const [deleting, setDeleting] = useState<DisplayRow[]>([]);
  const rows = useMemo(() => {
    const time = new Intl.DateTimeFormat("sv-SE", {
      dateStyle: "short",
      timeStyle: "medium",
      timeZone: utc ? "UTC" : undefined,
    });
    const pending = new Set(api.starting);
    return (api.data?.recordings ?? [])
      .map((row) => {
        const start =
          row.started_ns === null ? "—" : time.format(row.started_ns / 1e6);
        const downloading = row.downloading || pending.has(row.session_id);
        const idle =
          !api.readError &&
          row.status !== "recording" &&
          row.status !== "saving";
        return {
          ...row,
          start,
          downloading,
          download: idle && row.can_download,
          remove: idle && row.can_delete && !downloading,
        };
      })
      .sort((a, b) => (b.started_ns ?? -1) - (a.started_ns ?? -1));
  }, [utc, api.data, api.starting, api.readError]);

  const visible = rows.filter(
    (row) =>
      (!date || row.start.startsWith(date)) &&
      (!status || row.status === status),
  );
  const available = visible.filter((row) => row.download || row.remove);
  const chosen = available.filter((row) => selected.has(row.session_id));
  const all = chosen.length > 0 && chosen.length === available.length;
  const ids = chosen.map((row) => row.session_id);
  const deletable = new Set(
    rows.filter((row) => row.remove).map((row) => row.session_id),
  );

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }

  async function confirm() {
    await api.remove(deleting.map((row) => row.session_id));
    setDeleting([]);
    setSelected(new Set());
  }

  return (
    <>
      <RecordingOverview data={api.data} />
      <section className={`panel ${styles.library}`} aria-label="设备采集数据">
        <header className={styles.header}>
          <h2 className="panel-heading">
            <ListChecks size={19} />
            采集记录
          </h2>
          <span>
            {visible.length} 条 · {utc ? "UTC" : "本地时间"}
          </span>
          <button
            aria-label="刷新"
            className={styles.refresh}
            disabled={api.loading || api.deleting || api.starting.length > 0}
            onClick={() => {
              void api.refresh();
            }}
          >
            <RefreshCw size={15} />
            刷新
          </button>
        </header>
        <div className={styles.toolbar}>
          <div className={styles.filters}>
            <input
              aria-label="采集日期"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setSelected(new Set());
              }}
            />
            <select
              aria-label="采集状态"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setSelected(new Set());
              }}
            >
              <option value="">全部状态</option>
              {Object.entries(statusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            {(date || status) && (
              <button
                onClick={() => {
                  setDate("");
                  setStatus("");
                  setSelected(new Set());
                }}
              >
                清除筛选
              </button>
            )}
          </div>
          <form
            action={
              ids.length === 1
                ? recordingApi.download(ids[0])
                : recordingApi.downloadMany
            }
            method={ids.length === 1 ? "get" : "post"}
            target="recording-download"
            onSubmit={() => api.startDownload(ids)}
            className={styles.batch}
          >
            <label>
              <input
                type="checkbox"
                aria-label="全选当前列表"
                disabled={!available.length}
                checked={all}
                ref={(node) => {
                  if (node) node.indeterminate = !all && chosen.length > 0;
                }}
                onChange={() =>
                  setSelected(
                    all
                      ? new Set()
                      : new Set(available.map((row) => row.session_id)),
                  )
                }
              />
              全选
            </label>
            <span>已选 {ids.length} 条</span>
            {ids.length > 1 &&
              ids.map((id) => (
                <input key={id} type="hidden" name="session_ids" value={id} />
              ))}
            <button
              type="submit"
              disabled={!ids.length || !chosen.every((row) => row.download)}
            >
              <Download size={15} />
              下载所选
            </button>
            <button
              className={styles.danger}
              type="button"
              disabled={!ids.length || !chosen.every((row) => row.remove)}
              onClick={() => setDeleting(chosen)}
            >
              <Trash2 size={15} />
              删除所选
            </button>
          </form>
        </div>
        {api.notice && (
          <p role="status" className={styles.notice}>
            {api.notice}
          </p>
        )}
        {api.actionError && (
          <p role="alert" className={styles.error}>
            {api.actionError}
          </p>
        )}
        {api.readError && (
          <p role="alert" className={styles.error}>
            {api.readError}
            {api.data && "。当前显示上次读取的记录，操作已暂停。"}
          </p>
        )}
        {visible.length ? (
          <RecordingTable
            rows={visible}
            selected={selected}
            toggle={toggle}
            download={api.startDownload}
            remove={setDeleting}
          />
        ) : (
          !api.readError && (
            <p className={styles.empty}>
              {!api.data
                ? "正在读取采集记录…"
                : date || status
                  ? "没有符合筛选条件的记录"
                  : "暂无采集记录"}
            </p>
          )
        )}
      </section>
      <iframe
        hidden
        title="采集记录下载"
        name="recording-download"
        onLoad={(event) => api.downloadResponse(event.currentTarget)}
      />
      {deleting.length > 0 && (
        <DeleteDialog
          rows={deleting}
          deleting={api.deleting}
          blocked={deleting.some((row) => !deletable.has(row.session_id))}
          onClose={() => setDeleting([])}
          onConfirm={confirm}
        />
      )}
    </>
  );
}

export function DataWorkspace() {
  return useContext(LiveArmContext) ? <RecordingExplorer /> : <BatchExplorer />;
}
