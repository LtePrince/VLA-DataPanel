import { CircleAlert, Trash2 } from "lucide-react";
import { Modal } from "@/components/collection/CollectorDialog";
import {
  bytes,
  duration,
  totalSize,
  type DisplayRow,
} from "./recordingDisplay";
import styles from "./DataWorkspace.module.css";

export function DeleteDialog({
  rows,
  blocked,
  deleting,
  onClose,
  onConfirm,
}: {
  rows: DisplayRow[];
  blocked: boolean;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal title="永久删除采集记录" locked={deleting} onClose={onClose}>
      <p>
        将从设备上删除 {rows.length} 条记录，共 {totalSize(rows)}。
      </p>
      <ul className={styles.deleteList}>
        {rows.map((row) => (
          <li key={row.session_id}>
            <code>{row.session_id}</code>
            <span>{row.start}</span>
            <span>{duration(row.duration_s)}</span>
            <span>{bytes(row.size_bytes)}</span>
          </li>
        ))}
      </ul>
      <div className={styles.warning} role="alert">
        <CircleAlert size={17} />
        {blocked
          ? "记录状态已变化，请取消后刷新列表。"
          : "原始图像和关节数据将永久删除，无法恢复。"}
      </div>
      <footer className={styles.dialogActions}>
        <button disabled={deleting} onClick={onClose}>
          取消
        </button>
        <button
          className={styles.confirm}
          disabled={blocked || deleting}
          onClick={onConfirm}
        >
          <Trash2 size={16} />
          {deleting ? "删除中…" : "确认永久删除"}
        </button>
      </footer>
    </Modal>
  );
}
