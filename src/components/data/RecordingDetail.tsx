"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Download,
  FileText,
  Save,
  Settings2,
  Tag,
} from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import { recordingApi } from "@/lib/api/routes";
import { products } from "@/lib/products";
import {
  getPlayback,
  getRecording,
  playbackCameras,
  setRecordingProduct,
  type Playback,
  type PlaybackCamera,
  type RecordingInfo,
} from "@/lib/recordings";
import {
  bytes,
  downloadError,
  duration,
  statusLabels,
} from "./recordingDisplay";
import { cameraNames, RecordingPlayer } from "./RecordingPlayer";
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
    <section className={styles.editor} aria-label="商品标签设置">
      <h3>
        <Tag size={16} />
        商品标签
      </h3>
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

// 一张归档图像会被多次采样引用。只用本路递增的接收时间计算平均帧率。
function frameRate(playback: Playback | undefined, camera: PlaybackCamera) {
  let first = 0n;
  let last = -1n;
  let count = 0;
  for (const frame of playback?.frames ?? []) {
    const stamp = frame[camera];
    if (!stamp) continue;
    const ns = BigInt(stamp);
    if (ns <= last) continue;
    if (!count) first = ns;
    last = ns;
    count++;
  }
  if (count < 2) return "—";
  const hz = ((count - 1) * 1e9) / Number(last - first);
  return `${Number(hz.toFixed(2))} Hz`;
}

function Metadata({
  record,
  playback,
  onChange,
}: {
  record: RecordingInfo;
  playback?: Playback;
  onChange: (updated: RecordingInfo) => void;
}) {
  const [downloadFailure, setDownloadFailure] = useState("");
  const { target_hz, units } = record.config ?? {};
  const utc = usePreference("time") === "utc";
  const start =
    record.started_ns == null
      ? "—"
      : new Date(record.started_ns / 1e6).toLocaleString("sv-SE", {
          timeZone: utc ? "UTC" : undefined,
        });
  return (
    <>
      <div className={styles.summary}>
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
            <dt>大小</dt>
            <dd>{bytes(record.size_bytes)}</dd>
          </div>
        </dl>
        <form
          action={recordingApi.download(record.session_id)}
          method="get"
          target="recording-download"
          onSubmit={() => {
            setDownloadFailure("");
            onChange({ ...record, downloading: true, can_edit_product: false });
          }}
        >
          <button
            type="submit"
            disabled={!record.can_download || record.downloading}
          >
            <Download size={16} />
            {record.downloading ? "下载中" : "下载"}
          </button>
        </form>
        <iframe
          hidden
          title="采集记录下载"
          name="recording-download"
          onLoad={(event) => {
            const message = downloadError(event.currentTarget);
            if (message) setDownloadFailure(message);
          }}
        />
      </div>
      {downloadFailure && <p role="alert">{downloadFailure}</p>}
      <div className={styles.devices}>
        <section>
          <h3 title="按各路归档图像的接收时间计算，同一帧只计一次">
            <Camera size={16} />
            相机归档帧率
            {units?.depth && <small>深度单位 {units.depth}</small>}
          </h3>
          <dl>
            {playbackCameras.map((camera) => (
              <div key={camera}>
                <dt>{cameraNames[camera]}</dt>
                <dd>{frameRate(playback, camera)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className={styles.arms} aria-label="双臂配置">
          <h3>
            <Settings2 size={16} />
            双臂配置
          </h3>
          <dl>
            <div>
              <dt>关节采样频率</dt>
              <dd>{target_hz == null ? "—" : `${target_hz} Hz`}</dd>
            </div>
            <div>
              <dt>关节采样单位</dt>
              <dd>{units?.joints ?? "—"}</dd>
            </div>
            <div>
              <dt>采样数</dt>
              <dd>{record.samples ?? "—"}</dd>
            </div>
          </dl>
          <dl>
            <div>
              <dt>左臂关节回放</dt>
              <dd>
                <button disabled type="button" title="左臂关节回放功能尚未开放">
                  Replay
                </button>
              </dd>
            </div>
          </dl>
        </section>
        <ProductEditor record={record} onSaved={onChange} />
      </div>
      {record.error && <p role="alert">{record.error}</p>}
    </>
  );
}

export function RecordingDetail({ id }: { id: string }) {
  const [record, setRecord] = useState<RecordingInfo>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [playback, setPlayback] = useState<Playback>();
  const [playbackError, setPlaybackError] = useState("");
  const ready =
    record?.status === "complete" || record?.status === "incomplete";

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    getPlayback(id, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setPlayback(data);
      },
      (cause) => {
        if (!controller.signal.aborted) setPlaybackError(cause.message);
      },
    );
    return () => controller.abort();
  }, [id, ready]);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const item = await getRecording(id, controller.signal);
        if (controller.signal.aborted) return;
        setRecord(item);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      }
    }
    void refresh();
    return () => controller.abort();
  }, [id, attempt]);

  useEffect(() => {
    if (!record || error) return;
    const busy = record.status === "recording" || record.status === "saving";
    if (!busy && !record.downloading) return;
    const timer = setTimeout(
      () => setAttempt((n) => n + 1),
      record.downloading ? 1000 : 3000,
    );
    return () => clearTimeout(timer);
  }, [record, error]);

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
          <section className={`panel ${styles.details}`} aria-label="采集信息">
            <div className={styles.title}>
              <h2 className="panel-heading">
                <FileText size={17} />
                采集信息
              </h2>
              <code>{record.session_id}</code>
            </div>
            <Metadata
              record={record}
              playback={playback}
              onChange={setRecord}
            />
          </section>
          <RecordingPlayer
            status={record.status}
            playback={playback}
            error={playbackError}
          />
        </div>
      )}
    </>
  );
}
