import { useEffect, useRef, useState } from "react";
import {
  CameraOff,
  Expand,
  Film,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from "lucide-react";
import preview from "@/components/collection/Collector.module.css";
import { recordingApi } from "@/lib/api/routes";
import {
  playbackCameras,
  type Playback,
  type PlaybackCamera,
  type PlaybackFrame,
  type RecordingStatus,
} from "@/lib/recordings";
import styles from "./RecordingPlayer.module.css";

export const cameraNames = {
  wrist: "腕部相机",
  gemini: "Gemini 彩色",
  depth: "Gemini 深度",
};
const lookahead = 5;

function clock(ms: number) {
  const pad = (v: number) => String(Math.floor(v)).padStart(2, "0");
  return `${pad(ms / 60000)}:${pad((ms / 1000) % 60)}.${pad((ms / 10) % 100)}`;
}

// 取不晚于播放时刻的最后一组画面。采样间隔会变化，相邻采样也可能共用画面。
function frameAt(frames: PlaybackFrame[], ms: number) {
  let low = 0;
  let high = frames.length;
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2);
    if (frames[mid].at_ms <= ms) low = mid;
    else high = mid;
  }
  return low;
}

function Player({ playback }: { playback: Playback }) {
  const { session_id: id, frames, duration_ms: duration } = playback;
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [expanded, setExpanded] = useState<PlaybackCamera>();
  const position = useRef(0);
  const images = useRef(new Map<string, HTMLImageElement>());
  const index = frameAt(frames, time);

  useEffect(() => {
    if (!playing) return;
    let previous = performance.now();
    let animation: number;
    function tick(now: number) {
      const next = Math.min(
        duration,
        position.current + Math.max(0, now - previous) * speed,
      );
      previous = now;
      const target = frameAt(frames, next);
      // 限制在预载窗口内。网络较慢时三路一起等待，损坏的图像由对应镜头提示。
      const current = frameAt(frames, position.current);
      const frame = frames[Math.min(current + lookahead, target)];
      if (
        playbackCameras.every(
          (camera) =>
            !frame[camera] ||
            images.current.get(camera + frame[camera])?.complete,
        )
      ) {
        const ms = target > current + lookahead ? frame.at_ms : next;
        position.current = ms;
        setTime(ms);
        if (ms >= duration) {
          setPlaying(false);
          return;
        }
      }
      animation = requestAnimationFrame(tick);
    }
    function pauseIfHidden() {
      if (document.hidden) setPlaying(false);
    }
    animation = requestAnimationFrame(tick);
    document.addEventListener("visibilitychange", pauseIfHidden);
    return () => {
      cancelAnimationFrame(animation);
      document.removeEventListener("visibilitychange", pauseIfHidden);
    };
  }, [duration, frames, playing, speed]);

  function seek(ms: number) {
    position.current = ms;
    setTime(ms);
    setPlaying(false);
  }

  const upcoming = frames.slice(index, index + (playing ? lookahead + 1 : 1));
  return (
    <div
      onKeyDown={(event) => {
        if (event.key === "Escape") setExpanded(undefined);
      }}
    >
      <div className={expanded ? styles.expanded : preview.cameras}>
        {playbackCameras.map((camera) => {
          const name = cameraNames[camera];
          const full = expanded === camera;
          const stamps = new Set(upcoming.map((frame) => frame[camera]));
          return (
            <button
              key={camera}
              type="button"
              className={preview.camera}
              hidden={!!expanded && !full}
              aria-label={full ? "恢复三路画面" : "放大" + name}
              onClick={() => setExpanded(full ? undefined : camera)}
            >
              <span className={preview.placeholder}>
                <CameraOff size={22} />
                暂无画面
              </span>
              {[...stamps].map((stamp) => {
                if (!stamp) return null;
                const active = stamp === frames[index][camera];
                const key = camera + stamp;
                // JPEG 已由录制端编码。相同时间戳复用同一元素，离开窗口后释放。
                return (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={key}
                    ref={(node) => {
                      if (node) images.current.set(key, node);
                      else images.current.delete(key);
                    }}
                    alt={active ? name : ""}
                    hidden={!active}
                    src={recordingApi.frame(id, camera, stamp)}
                    onError={(event) => {
                      event.currentTarget.style.visibility = "hidden";
                    }}
                  />
                );
              })}
              <span className={preview.caption}>{name}</span>
              {full ? (
                <Minimize2 className={preview.expand} size={17} />
              ) : (
                <Expand className={preview.expand} size={17} />
              )}
            </button>
          );
        })}
      </div>
      <div className={styles.controls}>
        <input
          aria-label="回放进度"
          aria-valuetext={clock(time)}
          type="range"
          min={0}
          max={duration}
          step="any"
          value={time}
          onChange={(event) => seek(event.target.valueAsNumber)}
        />
        <button
          type="button"
          aria-label="上一帧"
          disabled={index === 0}
          onClick={() => seek(frames[index - 1].at_ms)}
        >
          <SkipBack size={16} />
        </button>
        <button
          type="button"
          className={styles.play}
          aria-label={playing ? "暂停" : "播放"}
          onClick={() => {
            if (time >= duration) seek(0);
            setPlaying(!playing);
          }}
        >
          {playing ? (
            <Pause size={17} fill="currentColor" />
          ) : (
            <Play size={17} fill="currentColor" />
          )}
        </button>
        <button
          type="button"
          aria-label="下一帧"
          disabled={index === frames.length - 1}
          onClick={() => seek(frames[index + 1].at_ms)}
        >
          <SkipForward size={16} />
        </button>
        <span>
          {clock(time)} <span>/ {clock(duration)}</span>
        </span>
        <select
          aria-label="播放速度"
          value={speed}
          onChange={(event) => setSpeed(Number(event.target.value))}
        >
          {[0.25, 0.5, 1, 1.5, 2].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function RecordingPlayer({
  status,
  playback,
  error,
}: {
  status: RecordingStatus;
  playback?: Playback;
  error: string;
}) {
  function content() {
    if (status === "abnormal") return <p>记录异常，无法回放</p>;
    if (status !== "complete" && status !== "incomplete")
      return <p>本次采集保存完成后可回放</p>;
    if (error) return <p role="alert">{error}</p>;
    if (!playback) return <p role="status">正在读取录像时间轴…</p>;
    if (!playback.frames.length) return <p>该记录没有可回放的画面</p>;
    return <Player playback={playback} />;
  }

  return (
    <section className={`panel ${styles.player}`}>
      <h2 className="panel-heading">
        <Film size={18} />
        视频回放
      </h2>
      {content()}
    </section>
  );
}
