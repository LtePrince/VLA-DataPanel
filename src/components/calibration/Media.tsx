/* eslint-disable @next/next/no-img-element -- 相机与本地记录按原始像素显示 */
import { useEffect, useState } from "react";
import { Maximize2, ImageOff } from "lucide-react";
import {
  root,
  images,
  degrees,
  names,
  type Job,
  type Point,
  type Pose,
} from "./model";
import { Modal } from "@/components/collection/CollectorDialog";
import s from "./Calibration.module.css";

export function Reference({ pose }: { pose: Pose }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className={s.emptyImg}>
      <ImageOff size={18} />
      无参考图
    </span>
  ) : (
    <img
      alt={pose + " 首拍参考"}
      src={root + "reference/" + pose}
      onError={() => setFailed(true)}
    />
  );
}
function Feed({
  source,
  label,
  live,
}: {
  source: string;
  label: string;
  live: boolean;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!live) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let current = "";
    async function load() {
      try {
        const result = await fetch(source, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!result.ok) throw Error();
        const file = await result.blob();
        if (ctrl.signal.aborted) return;
        if (current) URL.revokeObjectURL(current);
        current = URL.createObjectURL(file);
        setUrl(current);
      } catch {
        if (!ctrl.signal.aborted) setUrl("");
      }
      if (!ctrl.signal.aborted) timer = setTimeout(load, 300);
    }
    void load();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      if (current) URL.revokeObjectURL(current);
    };
  }, [source, live]);
  if (live && !url) return <span className={s.emptyImg}>等待读取</span>;
  return <img src={live ? url : source} alt={label} />;
}

export function Cameras({
  job,
  pose,
  preview = false,
  online = true,
  demo = false,
}: {
  job?: Job;
  pose: Pose;
  preview?: boolean;
  online?: boolean;
  demo?: boolean;
}) {
  const [zoom, setZoom] = useState<number>();
  const sources = ["wrist", "color", "depth"];
  const titles = ["X3 腕部", "Gemini 彩色", "Gemini 深度"];
  const base = preview ? root + "preview/" : images(job!.id, pose);
  const content = (n: number) => (
    <Feed
      key={base + pose + n}
      source={base + sources[n]}
      label={titles[n]}
      live={preview && !demo}
    />
  );
  return (
    <div className={s.cameras}>
      {sources.map((k, i) => (
        <button
          key={k}
          className={s.camera}
          type="button"
          disabled={!online}
          onClick={() => setZoom(i)}
          aria-label={"放大" + titles[i]}
        >
          {online ? (
            content(i)
          ) : (
            <span className={s.emptyImg}>
              <ImageOff />
              预览已关闭
            </span>
          )}
          <span className={s.camTitle}>{titles[i]}</span>
          {online && (
            <>
              <Maximize2 className={s.zoom} size={16} />
              <small>
                {preview
                  ? demo
                    ? "样例 · " + pose
                    : "现场预览"
                  : pose + " · 已保存"}
              </small>
            </>
          )}
        </button>
      ))}
      {zoom !== undefined && (
        <Modal title={titles[zoom]} wide onClose={() => setZoom(undefined)}>
          <div className={s.big}>{content(zoom)}</div>
        </Modal>
      )}
    </div>
  );
}

export function Compare({
  pose,
  job,
  point,
  target,
  close,
}: {
  pose: Pose;
  job?: Job;
  point?: Point;
  target: number[];
  close: () => void;
}) {
  return (
    <Modal
      title={pose + " · " + names[pose] + (point ? "　采集复核" : "　首拍参考")}
      wide
      onClose={close}
    >
      <div className={s.compare}>
        <figure>
          <Reference pose={pose} />
          <figcaption>首拍参考 · X3</figcaption>
        </figure>
        {point && job && (
          <figure>
            <img src={images(job.id, pose) + "wrist"} alt="本轮 X3" />
            <figcaption>{job.demo ? "演示样例" : "本轮采集"} · X3</figcaption>
          </figure>
        )}
        <table className={s.angles}>
          <thead>
            <tr>
              <th>关节</th>
              <th>目标</th>
              {point && (
                <>
                  <th>实测</th>
                  <th>偏差</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {target.map((v, i) => (
              <tr key={i}>
                <td>J{i + 1}</td>
                <td>{degrees(v)}</td>
                {point && (
                  <>
                    <td>{degrees(point.actual[i])}</td>
                    <td
                      className={
                        Math.abs(point.delta[i]) === point.error_deg
                          ? s.accent
                          : ""
                      }
                    >
                      {degrees(point.delta[i])}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={s.note}>
        {point
          ? "角度对应 Gemini 彩色帧，偏差为实测减首拍目标。"
          : "仅查看参考角度，不会驱动机械臂。"}
      </p>
    </Modal>
  );
}
