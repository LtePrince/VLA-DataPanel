"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Circle, Plus, Square, Undo2 } from "lucide-react";
import { sources, type Batch } from "@/lib/samples/batches";
import { saveBatch, useBatches } from "@/lib/samples/storage";
import { CameraPreview } from "./CameraPreview";
import { useDraft } from "./useDraft";
import styles from "./CollectionPanel.module.css";

function Elapsed({ startedAt }: { startedAt: number }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = () =>
      setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  const format = (n: number) => String(n).padStart(2, "0");
  return (
    <span className={styles.elapsed}>
      模拟采集中 · {format(Math.floor(seconds / 60))}:{format(seconds % 60)}
    </span>
  );
}

export function CollectionPanel() {
  const [draft, update] = useDraft();
  const { source, product, episodes, startedAt, lastAt } = draft;
  const latest = useBatches()[0];
  const [error, setError] = useState("");
  const previous = episodes.at(-1);

  function start() {
    if (startedAt || !product.trim()) return;
    const now = Date.now();
    update({ ...draft, product: product.trim(), startedAt: now, lastAt: now });
  }

  function record() {
    const now = Date.now();
    const seconds = Math.max(
      0.1,
      Math.round((now - (lastAt ?? now)) / 100) / 10,
    );
    update({
      ...draft,
      lastAt: now,
      episodes: [
        ...episodes,
        { seconds, verdict: "待判", reason: "等待人工质检" },
      ],
    });
  }

  function discard() {
    if (!previous || previous.locked) return;
    update({
      ...draft,
      episodes: [
        ...episodes.slice(0, -1),
        {
          ...previous,
          verdict: "不合格",
          reason: "现场丢弃，已锁定",
          locked: true,
        },
      ],
    });
  }

  function stop() {
    const id = `${source === "主从遥操作" ? "teleop" : "X3"}_${startedAt}`;
    if (episodes.length && !saveBatch({ id, source, product, episodes })) {
      setError(
        "批次保存失败，草稿仍保留。请检查浏览器存储权限或可用空间后重试。",
      );
      return;
    }
    setError("");
    update({ source, product: episodes.length ? "" : product, episodes: [] });
  }

  return (
    <div className={styles.dashboard}>
      <form
        className={`panel ${styles.form}`}
        onSubmit={(event) => {
          event.preventDefault();
          start();
        }}
      >
        <div className={styles.header}>
          <h2 className="panel-heading">采集设置</h2>
          {startedAt && <Elapsed startedAt={startedAt} />}
        </div>
        <div className={styles.field}>
          采集来源
          <div role="group" className="segmented" aria-label="采集来源">
            {sources.map((item) => (
              <button
                type="button"
                key={item}
                aria-pressed={source === item}
                disabled={!!startedAt}
                onClick={() => update({ ...draft, source: item })}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <label className={styles.field}>
          商品名称
          <input
            required
            maxLength={64}
            placeholder="请输入商品名称"
            value={product}
            disabled={!!startedAt}
            onChange={({ target }) =>
              update({ ...draft, product: target.value })
            }
          />
        </label>
        <p>仅在本浏览器保存模拟记录，不连接设备、不录制视频。</p>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.actions}>
          {startedAt ? (
            <>
              <button type="button" className={styles.primary} onClick={record}>
                <Plus size={16} />
                记录一条
              </button>
              <button
                type="button"
                onClick={discard}
                disabled={!previous || previous.locked}
              >
                <Undo2 size={15} />
                丢弃上一条
              </button>
              <button type="button" onClick={stop}>
                <Square size={12} fill="currentColor" />
                {episodes.length ? "停止并保存" : "取消采集"}
              </button>
            </>
          ) : (
            <button
              type="submit"
              className={styles.primary}
              disabled={!product.trim()}
            >
              <Circle size={12} fill="currentColor" />
              开始模拟采集
            </button>
          )}
        </div>
      </form>
      <CameraPreview />
      <section className={`panel ${styles.recent}`}>
        <h2 className="panel-heading">{startedAt ? "当前批次" : "最近采集"}</h2>
        {startedAt ? (
          <div className={styles.summary} role="status">
            <strong>{product}</strong>
            <span>{source}</span>
            <span>记录 {episodes.length} 条</span>
            <span>
              已丢弃 {episodes.filter((item) => item.locked).length} 条
            </span>
          </div>
        ) : latest ? (
          <SavedBatch batch={latest} />
        ) : (
          <p>暂无采集记录</p>
        )}
      </section>
    </div>
  );
}

function SavedBatch({ batch }: { batch: Batch }) {
  return (
    <>
      <div className={styles.summary} role="status">
        <strong>{batch.product}</strong>
        <span>{batch.source}</span>
        <span>{batch.episodes.length} 条</span>
        <code>{batch.id}</code>
      </div>
      <Link
        href={`/data?batch=${encodeURIComponent(batch.id)}`}
        className={styles.link}
      >
        进入质检 <ArrowRight size={15} />
      </Link>
    </>
  );
}
