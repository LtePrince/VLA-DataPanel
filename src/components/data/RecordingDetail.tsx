"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Camera,
  FileText,
  Save,
  Settings2,
  Tag,
} from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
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
import { bytes, duration, statusLabels } from "./recordingDisplay";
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
    <section className={styles.editor}>
      <span>
        <Tag size={15} />
        商品标签
      </span>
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
}: {
  record: RecordingInfo;
  playback?: Playback;
}) {
  const { target_hz, units, home } = record.config ?? {};
  const points = [
    ["HOME", home?.home_deg],
    ["途经点", home?.via_deg],
  ] as const;
  const utc = usePreference("time") === "utc";
  const start =
    record.started_ns == null
      ? "—"
      : new Date(record.started_ns / 1e6).toLocaleString("sv-SE", {
          timeZone: utc ? "UTC" : undefined,
        });
  return (
    <>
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
        <div>
          <dt>关节采样频率</dt>
          <dd>{target_hz == null ? "—" : `${target_hz} Hz`}</dd>
        </div>
      </dl>
      <div className={styles.devices}>
        <div>
          <h3 title="按各路归档图像的接收时间计算，同一帧只计一次">
            <Camera size={16} />
            相机归档帧率
            {units?.depth && <small>深度单位 {units.depth}</small>}
          </h3>
          <dl className={styles.cameras}>
            {playbackCameras.map((camera) => (
              <div key={camera}>
                <dt>{cameraNames[camera]}</dt>
                <dd>{frameRate(playback, camera)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <div className={styles.armHeader}>
            <h3>
              <Settings2 size={16} />
              双臂配置
            </h3>
            {units?.joints && <small>关节采样单位 {units.joints}</small>}
            <button disabled type="button" title="关节回放功能尚未开放">
              Replay
            </button>
          </div>
          {home?.home_deg || home?.via_deg ? (
            <table aria-label="双臂共用关节角">
              <thead>
                <tr>
                  <th scope="col">关节</th>
                  {[1, 2, 3, 4, 5, 6, 7].map((j) => (
                    <th key={j} scope="col">
                      J{j}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {points.map(
                  ([label, angles]) =>
                    angles && (
                      <tr key={label}>
                        <th scope="row">{label}</th>
                        {angles.map((angle, i) => (
                          <td key={i}>{angle}°</td>
                        ))}
                      </tr>
                    ),
                )}
              </tbody>
            </table>
          ) : (
            <p>此记录未保存 HOME 与途经点</p>
          )}
        </div>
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
              <ProductEditor record={record} onSaved={setRecord} />
            </div>
            <Metadata record={record} playback={playback} />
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
