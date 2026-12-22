import { useEffect, useRef, useState } from "react";
import {
  Axis3D,
  Box,
  Grid2X2,
  Maximize,
  Minimize,
  RotateCcw,
} from "lucide-react";
import type { Joint } from "./useArmFeedback";
import type { createScene } from "./neroScene";
import styles from "./ArmScene.module.css";

type Scene = Awaited<ReturnType<typeof createScene>>;

export function ArmScene({ joints }: { joints: Joint[] }) {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<Scene>();
  const [error, setError] = useState(false);
  const [axes, setAxes] = useState(true);
  const [grid, setGrid] = useState(true);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let view: Scene | undefined;
    async function start() {
      const { createScene } = await import("./neroScene");
      if (signal.aborted) return;
      view = await createScene(canvas.current!, signal);
      if (signal.aborted) view.dispose();
      else setScene(view);
    }
    void start().catch(() => {
      if (!signal.aborted) setError(true);
    });
    const changed = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      controller.abort();
      view?.dispose();
      document.removeEventListener("fullscreenchange", changed);
    };
  }, []);

  useEffect(
    () => scene?.update(joints, grid, axes),
    [scene, joints, grid, axes],
  );
  const fullLabel = full ? "退出视图全屏" : "视图全屏";

  return (
    <section
      ref={root}
      aria-label="机械臂三维视图"
      className={`panel ${styles.scene}`}
    >
      <canvas
        ref={canvas}
        aria-label="NERO 七轴机械臂姿态"
        onDoubleClick={() => scene?.reset()}
      />
      <h2>
        <Box size={18} />
        三维视图
      </h2>
      {scene && (
        <>
          <div className={styles.tools} role="group" aria-label="视图工具">
            <button
              aria-pressed={grid}
              aria-label="显示网格"
              data-tooltip="显示网格"
              onClick={() => setGrid(!grid)}
            >
              <Grid2X2 />
            </button>
            <button
              aria-pressed={axes}
              aria-label="显示坐标轴"
              data-tooltip="显示坐标轴"
              onClick={() => setAxes(!axes)}
            >
              <Axis3D />
            </button>
            <button
              aria-label="重置视角"
              data-tooltip="重置视角"
              onClick={() => scene.reset()}
            >
              <RotateCcw />
            </button>
            {document.fullscreenEnabled && (
              <button
                aria-label={fullLabel}
                data-tooltip={fullLabel}
                onClick={() =>
                  full
                    ? document.exitFullscreen()
                    : root.current?.requestFullscreen()
                }
              >
                {full ? <Minimize /> : <Maximize />}
              </button>
            )}
          </div>
          <p className={styles.hint}>拖动旋转 · 滚轮或双指缩放</p>
        </>
      )}
      {!scene && (
        <p role="status" className={styles.loading}>
          {error
            ? "三维视图不可用，请检查 WebGL 2 和模型加载状态"
            : "正在加载机械臂模型…"}
        </p>
      )}
    </section>
  );
}
