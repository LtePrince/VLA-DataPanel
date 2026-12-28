"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, FileText, RotateCcw, Save, Tag } from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { products } from "@/lib/products";
import {
  getRecording,
  setRecordingProduct,
  type RecordingInfo,
} from "@/lib/recordings";
import { bytes, duration, statusLabels } from "./recordingDisplay";
import { RecordingPlayer } from "./RecordingPlayer";
import styles from "./RecordingDetail.module.css";

function ProductEditor({
  record,
  onSaved,
}: {
  record: RecordingInfo;
  onSaved: (updated: RecordingInfo) => void;
}) {
  const current = record.product?.id ?? "";
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = draft ?? current;
  const disabled = saving || !record.can_edit_product;

  async function save() {
    if (disabled || selected === current) return;
    const product = products.find((item) => item.id === selected) ?? null;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await setRecordingProduct(record.session_id, product);
      onSaved(updated);
      setDraft(undefined);
      setNotice(product ? "商品标签已保存" : "商品标签已清除");
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.editor}>
      <h2 className="panel-heading">
        <Tag size={17} />
        商品标签
      </h2>
      <select
        aria-label="商品标签"
        value={selected}
        disabled={disabled}
        onChange={(event) => {
          setDraft(event.target.value);
          setNotice("");
          setError("");
        }}
      >
        <option value="">无标签</option>
        {record.product && !products.some((item) => item.id === current) && (
          <option disabled value={current}>
            {record.product.name} · {current}
          </option>
        )}
        {products.map(({ id, name }) => (
          <option key={id} value={id}>
            {name} · {id}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={save}
        disabled={disabled || selected === current}
      >
        <Save size={15} />
        {saving ? "正在保存" : "保存标签"}
      </button>
      {!record.can_edit_product && (
        <p>
          {record.downloading ? "下载完成后可编辑标签" : "当前记录暂不可编辑"}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

function Metadata({ record }: { record: RecordingInfo }) {
  const utc = usePreference("time") === "utc";
  const start =
    record.started_ns == null
      ? "—"
      : new Date(record.started_ns / 1e6).toLocaleString("sv-SE", {
          timeZone: utc ? "UTC" : undefined,
        });
  return (
    <section>
      <h2 className="panel-heading">
        <FileText size={17} />
        采集信息
      </h2>
      <code className={styles.id}>{record.session_id}</code>
      <dl className={styles.info}>
        <div>
          <dt>{utc ? "起始时间 (UTC)" : "起始时间"}</dt>
          <dd>{start}</dd>
        </div>
        <div>
          <dt>时长</dt>
          <dd>{duration(record.duration_s)}</dd>
        </div>
        <div>
          <dt>采样数</dt>
          <dd>{record.samples ?? "—"}</dd>
        </div>
        <div>
          <dt>大小</dt>
          <dd>{bytes(record.size_bytes)}</dd>
        </div>
      </dl>
      {record.error && <p role="alert">{record.error}</p>}
    </section>
  );
}

export function RecordingDetail({ id }: { id: string }) {
  const [record, setRecord] = useState<RecordingInfo>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const item = await getRecording(id, controller.signal);
        if (controller.signal.aborted) return;
        setRecord(item);
        if (
          item.status === "recording" ||
          item.status === "saving" ||
          item.downloading
        )
          timer = setTimeout(refresh, 3000);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, attempt]);

  return (
    <>
      <header className={styles.header}>
        <Link href="/data">
          <ArrowLeft size={16} />
          返回列表
        </Link>
        <h1>数据详情</h1>
        {record && (
          <span data-status={record.status}>{statusLabels[record.status]}</span>
        )}
        <button type="button" disabled title="关节回放功能尚未开放">
          <RotateCcw size={16} />
          关节数据 Replay
        </button>
      </header>
      {error ? (
        <div className={styles.failure} role="alert">
          {error}
          <button
            onClick={() => {
              setError("");
              setAttempt((n) => n + 1);
            }}
          >
            重新读取
          </button>
        </div>
      ) : !record ? (
        <p role="status">正在读取采集记录…</p>
      ) : (
        <div className={styles.layout}>
          <aside className={`panel ${styles.details}`}>
            <Metadata record={record} />
            <ProductEditor record={record} onSaved={setRecord} />
          </aside>
          <RecordingPlayer id={id} status={record.status} />
        </div>
      )}
    </>
  );
}
