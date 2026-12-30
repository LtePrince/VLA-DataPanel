"use client";
import {
  createContext,
  useContext,
  useCallback,
  useRef,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Square, ScanLine } from "lucide-react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { query, phases, order, type Action, type Snapshot } from "./model";
import s from "./Calibration.module.css";

type Controls = {
  data?: Snapshot;
  error: string;
  pending: boolean;
  unavailable: boolean;
  send: (action: Action, dwell?: number, revision?: string) => Promise<boolean>;
};
const Control = createContext<Controls | null>(null);
export function usePoseCalibration() {
  return useContext(Control)!;
}
export function useCalibrationJob() {
  const c = useContext(Control);
  return c?.data?.active ? c.data.job?.id : undefined;
}
const marker = "vla-pose-calibration-active";
function remember(active: boolean) {
  try {
    if (active) localStorage.setItem(marker, "1");
    else localStorage.removeItem(marker);
  } catch {
    /* 隐私模式下仍可在标定页恢复。 */
  }
}
function validate(d: Snapshot, live: boolean) {
  if (
    !d ||
    d.demo !== !live ||
    typeof d.active !== "boolean" ||
    (d.active && !d.job) ||
    (d.job && (!Array.isArray(d.job.points) || !(d.job.phase in phases))) ||
    !order.every((p) => d.targets?.[p]?.length === 7)
  )
    throw new Error("标定状态不完整或设备来源不匹配");
  remember(d.active);
  return d;
}
export function CalibrationProvider({
  children,
  localDemo,
}: {
  children: ReactNode;
  localDemo: boolean;
}) {
  const here = usePathname() === "/calibration";
  const live = useContext(LiveArmContext);
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  const [commandError, setCommandError] = useState("");
  const [pending, setPending] = useState(false);
  const [watch, setWatch] = useState(false);
  const configured = live || localDemo;
  const busy = useRef(false);
  const seq = useRef(0);
  const job = data?.job;
  const active = data?.active;
  const send = useCallback(
    async (action: Action, dwell?: number, revision?: string) => {
      if (busy.current || !data) return false;
      busy.current = true;
      seq.current++;
      setPending(true);
      setCommandError("");
      if (action === "auto" || action === "home") {
        remember(true);
        setWatch(true);
      }
      try {
        const res = await query<Snapshot>("actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            confirmed: action === "home" || action === "auto",
            demo: data.demo,
            dwell,
            revision,
            job_id: action === "stop" ? job?.id : undefined,
          }),
        });
        setData(validate(res, live));
        setError("");
        return true;
      } catch (e) {
        setCommandError((e as Error).message);
        setError("操作结果待核对，正在重新读取设备状态…");
        return false;
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [data, job, live],
  );
  useEffect(() => {
    if (!configured) return;
    const resume = () => {
      try {
        setWatch(localStorage.getItem(marker) === "1");
      } catch {}
    };
    const sync = (event: StorageEvent) => {
      if (event.key === marker) resume();
    };
    resume();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [configured]);
  useEffect(() => {
    if (!configured || (!here && !active && !watch)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const id = seq.current;
      if (!busy.current) {
        try {
          const res = await query<Snapshot>(here ? "state" : "active", {
            signal: controller.signal,
          });
          if (!controller.signal.aborted && id === seq.current) {
            setData(validate(res, live));
            if (!res.active) setWatch(false);
            else setCommandError("");
            setError("");
          }
        } catch (e) {
          if (!controller.signal.aborted && id === seq.current)
            setError((e as Error).message);
        }
      }
      if (!controller.signal.aborted)
        timer = setTimeout(poll, active ? 220 : here ? 1000 : 2500);
    }
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [here, active, configured, live, watch]);
  return (
    <Control
      value={{
        data,
        error: configured
          ? error || commandError
          : "标定服务未连接，请启动本地标定演示或配置 DataCenter。",
        unavailable: !!error || !configured,
        pending,
        send,
      }}
    >
      {!here && active && job && (
        <aside className={s.banner} aria-label="标定任务">
          <ScanLine size={17} />
          <Link href="/calibration">
            左臂{job.kind === "home" ? "归位" : "标定"} · {job.pose}{" "}
            {phases[job.phase]}{" "}
            {job.kind === "auto" && " · " + job.points.length + "/6"}
          </Link>
          {(error || commandError) && (
            <span role="alert">{error || commandError}</span>
          )}
          <button
            className={s.stop}
            disabled={pending}
            onClick={() => void send("stop")}
          >
            <Square size={12} fill="currentColor" />
            停止{job.kind === "home" ? "归位" : "标定"}
          </button>
        </aside>
      )}
      {children}
    </Control>
  );
}
