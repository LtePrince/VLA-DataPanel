import { useCallback, useEffect, useId, useState } from "react";
import { CameraOff, Expand } from "lucide-react";
import { collectorApi } from "@/lib/api/routes";
import type { CollectorState } from "@/lib/collector";
import { Modal } from "./CollectorDialog";
import { Snapshot } from "./Snapshot";
import styles from "./Collector.module.css";

const cameras = {
  wrist: "腕部相机",
  gemini: "Gemini 彩色",
  depth: "Gemini 深度",
};
type Camera = keyof typeof cameras;

// 本地演示用同一个料箱模型，三个视图不访问设备或媒体接口。
function SampleView({ camera }: { camera: Camera }) {
  const id = useId();
  const depth = camera === "depth";
  const top = camera === "wrist";
  const boxes = [
    [125, 92, 113, 88, -12],
    [261, 76, 106, 106, 6],
    [405, 110, 111, 87, -8],
    [189, 213, 116, 86, 8],
    [337, 205, 122, 94, -9],
  ];
  const palette = depth
    ? ["#514daf", "#883cac", "#6d4abe", "#544cc2", "#b63991"]
    : ["#dda675", "#9fc9c7", "#d9b993", "#8eb5cc", "#d5a26f"];
  return (
    <svg
      className={styles.sample}
      viewBox={top ? "72 -60 496 496" : "0 0 640 360"}
      aria-hidden="true"
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={depth ? "#0c274a" : "#637883"} />
          <stop offset="1" stopColor={depth ? "#093975" : "#253a48"} />
        </linearGradient>
      </defs>
      <rect x="-10" y="-100" width="700" height="660" fill={`url(#${id})`} />
      <g transform={top ? "rotate(-8 320 180)" : "matrix(.9 0 .14 .8 4 22)"}>
        <rect x="61" y="48" width="518" height="318" rx="20" fill="#02091aa3" />
        <rect
          x="61"
          y="26"
          width="518"
          height="315"
          rx="18"
          fill={depth ? "#2bb7bd" : "#205977"}
          stroke={depth ? "#51d6ad" : "#70acc1"}
          strokeWidth="10"
        />
        <rect
          x="84"
          y="63"
          width="466"
          height="255"
          rx="13"
          fill={depth ? "#1c5494" : "#12405a"}
        />
        {boxes.map(([x, y, w, h, a], i) => (
          <g
            key={i}
            transform={`translate(${x},${y}) rotate(${a} ${w / 2} ${h / 2})`}
          >
            <rect
              width={w}
              height={h}
              y={top ? 5 : 16}
              rx="4"
              fill="#10142470"
            />
            <rect
              width={w}
              height={h}
              y={top ? 3 : 12}
              rx="4"
              fill={depth ? "#345ab9" : "#83583c"}
            />
            <rect width={w} height={h} rx="4" fill={palette[i]} />
            {!depth && (
              <>
                <path
                  d={`M${w / 2} 0 V${h}`}
                  stroke="#ffefc04d"
                  strokeWidth="19"
                />
                <path
                  d={`M${w / 2} 0 V${h}`}
                  stroke="#7c58256b"
                  strokeWidth="1.5"
                />
                <rect
                  x={w - 39}
                  y="14"
                  width="29"
                  height="19"
                  rx="1"
                  fill="#f4efe4"
                />
                <path
                  d={`M${w - 35} 18 h20 m-20 4 h12 m-12 6 h18`}
                  stroke="#465156"
                  strokeWidth="2"
                />
              </>
            )}
          </g>
        ))}
      </g>
      {top && (
        <g fill="#12212f" stroke="#718695" strokeWidth="3">
          <path d="M62 110h65l36 26v95l-36 25H62Z" />
          <path d="M578 110h-65l-36 26v95l36 25h65Z" />
        </g>
      )}
    </svg>
  );
}

function Stream({ camera, full }: { camera: Camera; full: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = collectorApi.camera(
    full && camera === "wrist" ? "wrist-full" : camera,
  );
  // 卸载时显式断开持续响应，避免浏览器继续接收已移出页面的 MJPEG。
  const attach = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      img.src = src;
      return () => img.removeAttribute("src");
    },
    [src],
  );
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(false), 1800);
    return () => clearTimeout(timer);
  }, [failed]);
  if (failed)
    return (
      <span className={styles.placeholder}>
        <CameraOff size={21} />
        正在重连
      </span>
    );
  // MJPEG 是连续响应，需要由浏览器直接消费，避免被 Next 图片优化器缓存。
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={attach} alt={cameras[camera]} onError={() => setFailed(true)} />
  );
}

export function CameraGrid({
  live,
  preview,
  recording,
}: {
  live: boolean;
  preview?: CollectorState["preview"];
  recording: boolean;
}) {
  const [expanded, setExpanded] = useState<Camera>();
  const ready = (camera: Camera) =>
    preview?.enabled &&
    preview.user_on &&
    (camera === "wrist" ? preview.wrist : preview.gemini);
  const view = (camera: Camera) =>
    !ready(camera) ? (
      <span className={styles.placeholder}>
        <CameraOff size={23} />
        {!preview
          ? "等待连接"
          : !preview.enabled
            ? "未配置相机"
            : !preview.user_on
              ? "预览已关闭"
              : "等待画面"}
      </span>
    ) : live ? (
      <Stream camera={camera} full={camera === expanded} />
    ) : (
      <SampleView camera={camera} />
    );
  return (
    <section aria-label="相机画面" className={styles.cameras}>
      {(Object.keys(cameras) as Camera[]).map((camera) => (
        <button
          key={camera}
          type="button"
          className={styles.camera}
          disabled={!ready(camera)}
          onClick={() => setExpanded(camera)}
          aria-label={`放大${cameras[camera]}`}
        >
          {expanded !== camera && view(camera)}
          <span className={styles.caption}>{cameras[camera]}</span>
          {ready(camera) && <Expand className={styles.expand} size={17} />}
          {!live && ready(camera) && (
            <span className={styles.sim}>模拟画面</span>
          )}
          {recording && <span className={styles.rec}>采集中</span>}
        </button>
      ))}
      {expanded && (
        <Modal
          wide
          title={cameras[expanded]}
          onClose={() => setExpanded(undefined)}
        >
          <div className={styles.zoom} data-wrist={expanded === "wrist"}>
            {view(expanded)}
          </div>
          <Snapshot camera={expanded} live={live} ready={!!ready(expanded)} />
        </Modal>
      )}
    </section>
  );
}
