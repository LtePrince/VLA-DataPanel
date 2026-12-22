import { useEffect, useRef, useState } from "react";
import { CameraOff, X } from "lucide-react";
import styles from "./CollectionPanel.module.css";

export function CameraPreview() {
  const selector = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");

  useEffect(() => {
    const video = player.current;
    if (!video || !file) return;
    const url = URL.createObjectURL(file);
    video.src = url;
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <section className={`panel ${styles.preview}`}>
      <div className={styles.header}>
        <h2 className="panel-heading">{file ? "本地预览" : "相机预览"}</h2>
        <input
          ref={selector}
          type="file"
          accept="video/*"
          aria-label="本地视频文件"
          hidden
          onChange={({ currentTarget }) => {
            const selected = currentTarget.files?.[0];
            if (!selected) return;
            currentTarget.value = "";
            setError("");
            setFile(selected);
          }}
        />
        <button
          className={styles.link}
          onClick={() => selector.current?.click()}
        >
          {file ? "更换视频" : "选择本地视频"}
        </button>
      </div>
      <div className={styles.screen}>
        {file ? (
          <video
            controls
            playsInline
            ref={player}
            aria-label={file.name}
            onError={() => {
              setFile(undefined);
              setError("无法播放该视频，请重新选择。");
            }}
          />
        ) : (
          <>
            <CameraOff size={26} />
            <p role={error ? "alert" : "status"}>{error || "相机未连接"}</p>
          </>
        )}
      </div>
      {file ? (
        <div className={styles.filename}>
          <span data-tooltip={file.name}>{file.name}</span>
          <button
            className={styles.link}
            aria-label="移除预览"
            onClick={() => setFile(undefined)}
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <p>可在本机预览视频，文件不会上传或保存。</p>
      )}
    </section>
  );
}
