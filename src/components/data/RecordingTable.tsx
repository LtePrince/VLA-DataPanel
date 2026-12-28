import Link from "next/link";
import { Download, FileText, Tag, Trash2 } from "lucide-react";
import { recordingApi } from "@/lib/api/routes";
import {
  bytes,
  duration,
  statusLabels,
  type DisplayRow,
} from "./recordingDisplay";
import styles from "./DataWorkspace.module.css";

export function RecordingTable({
  rows,
  selected,
  toggle,
  download,
  remove,
}: {
  rows: DisplayRow[];
  selected: Set<string>;
  toggle: (id: string) => void;
  download: (ids: string[]) => void;
  remove: (rows: DisplayRow[]) => void;
}) {
  return (
    <table className={styles.table} aria-label="采集记录">
      <thead>
        <tr>
          <th>选择</th>
          <th aria-sort="descending">起始时间 ↓</th>
          <th>记录编号</th>
          <th>时长</th>
          <th>采样数</th>
          <th>大小</th>
          <th>状态</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const id = row.session_id;
          const disabled = !row.download && !row.remove;
          const checked = !disabled && selected.has(id);
          return (
            <tr key={id} data-selected={checked}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`选择 ${id}`}
                  disabled={disabled}
                  checked={checked}
                  onChange={() => toggle(id)}
                />
              </td>
              <td>{row.start}</td>
              <td>
                {id}
                {row.product && (
                  <span className={styles.product}>
                    <Tag size={12} />
                    {row.product.name}
                  </span>
                )}
              </td>
              <td data-label="时长">{duration(row.duration_s)}</td>
              <td data-label="采样数">{row.samples ?? "—"}</td>
              <td data-label="大小">{bytes(row.size_bytes)}</td>
              <td className={styles.state}>
                <span data-status={row.status}>{statusLabels[row.status]}</span>
                {row.downloading && <span>下载中</span>}
                {row.error && <small>{row.error}</small>}
              </td>
              <td>
                <div className={styles.rowActions}>
                  <Link
                    href={`/data/${id}`}
                    prefetch={false}
                    aria-label={`详情 ${id}`}
                  >
                    <FileText size={15} />
                    详情
                  </Link>
                  <a
                    href={row.download ? recordingApi.download(id) : undefined}
                    role="link"
                    target="recording-download"
                    aria-label={`下载 ${id}`}
                    aria-disabled={!row.download}
                    onClick={() => {
                      if (row.download) download([id]);
                    }}
                  >
                    <Download size={15} />
                    下载
                  </a>
                  <button
                    disabled={!row.remove}
                    aria-label={`删除 ${id}`}
                    onClick={() => remove([row])}
                  >
                    <Trash2 size={15} />
                    删除
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
