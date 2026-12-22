import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { resultOf, type Batch } from "@/lib/samples/batches";
import { saveBatch } from "@/lib/samples/storage";
import styles from "./BatchExplorer.module.css";

export function QualityReport({ batch }: { batch: Batch }) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const count = batch.episodes.filter(
    (item) => resultOf(item) === "待判",
  ).length;
  function review(index: number, value?: "合格" | "不合格") {
    const episodes = batch.episodes.map((ep, i) =>
      i === index && !ep.locked ? { ...ep, review: value } : ep,
    );
    const saved = saveBatch({ ...batch, episodes });
    setMessage(
      saved
        ? `第 ${index + 1} 条${value ? "已判为" + value : "已恢复原判"}`
        : "保存失败，请检查浏览器存储设置。",
    );
  }
  return (
    <section className={`panel ${styles.library}`}>
      <div className={styles.toolbar}>
        <Link href="/data">
          <ArrowLeft size={15} />
          批次列表
        </Link>
        <div className={styles.product}>
          <h2>{batch.product}</h2>
          <code>{batch.id}</code>
        </div>
        <span>
          {batch.source} · 共 {batch.episodes.length} 条 · {count} 条待判
        </span>
        <a
          className={styles.download}
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(
              JSON.stringify({ demo: true, ...batch }, null, 2),
            )
          }
          download={batch.id + ".json"}
        >
          <Download size={15} />
          导出记录
        </a>
      </div>
      <div className={styles.options}>
        <label className={styles.filter}>
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => setPending(e.target.checked)}
          />
          只看待判
        </label>
        <span role="status">{message}</span>
      </div>
      <table
        className={styles.quality}
        aria-label={batch.product + "逐条质检结果"}
      >
        <thead>
          <tr>
            <th>条号</th>
            <th>时长</th>
            <th>结果</th>
            <th>判定依据</th>
            <th>人工复核</th>
          </tr>
        </thead>
        <tbody>
          {batch.episodes.map((item, i) => {
            const verdict = resultOf(item);
            if (pending && verdict !== "待判") return null;
            return (
              <tr key={i}>
                <td>{String(i + 1).padStart(2, "0")}</td>
                <td>{item.seconds.toFixed(1)} s</td>
                <td data-verdict={verdict}>{verdict}</td>
                <td>{item.review ? "人工复核" : item.reason}</td>
                <td>
                  {item.locked ? (
                    "已锁定"
                  ) : (
                    <div
                      className={styles.actions}
                      role="group"
                      aria-label={`第 ${i + 1} 条复核`}
                    >
                      {(["合格", "不合格"] as const).map((value) => (
                        <button
                          key={value}
                          aria-pressed={item.review === value}
                          onClick={() => review(i, value)}
                        >
                          {value}
                        </button>
                      ))}
                      {item.review && (
                        <button onClick={() => review(i)}>恢复原判</button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pending && !count && <p className={styles.empty}>本批次已全部判定</p>}
      <footer>
        质检结果仅保存在当前浏览器。导出文件包含批次和质检记录，不含视频。
      </footer>
    </section>
  );
}
