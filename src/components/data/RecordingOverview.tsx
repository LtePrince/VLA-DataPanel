import {
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  Database,
  Files,
  HardDrive,
  type LucideIcon,
} from "lucide-react";
import type { Recordings, RecordingStatus } from "@/lib/recordings";
import { bytes, totalSize } from "./recordingDisplay";
import styles from "./DataWorkspace.module.css";

export function RecordingOverview({ data }: { data?: Recordings }) {
  const all = data?.recordings;
  const disk = data?.disk;
  const count = (status: RecordingStatus) =>
    all?.filter((row) => row.status === status).length;
  const metrics: [string, LucideIcon, number | string | undefined][] = [
    ["记录总数", Files, all?.length],
    ["已完成", CheckCircle2, count("complete")],
    ["未完成", CircleDashed, count("incomplete")],
    ["异常", CircleAlert, count("abnormal")],
    ["数据大小", Database, all && totalSize(all)],
  ];
  return (
    <dl className={`panel ${styles.overview}`} aria-label="采集概览">
      {metrics.map(([label, Icon, value]) => (
        <div key={label}>
          <dt>
            <Icon size={16} />
            {label}
          </dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
      <div className={styles.disk}>
        <dt>
          <HardDrive size={16} />
          磁盘可用 / 总量
        </dt>
        <dd>
          {disk ? (
            <>
              {bytes(disk.free_bytes)}{" "}
              <small>/ {bytes(disk.total_bytes)}</small>
            </>
          ) : (
            "—"
          )}
        </dd>
        {disk && disk.total_bytes > 0 && (
          <progress
            aria-label="磁盘已用空间"
            title={`已用 ${bytes(disk.used_bytes)}`}
            max={disk.total_bytes}
            value={disk.used_bytes}
          />
        )}
      </div>
    </dl>
  );
}
