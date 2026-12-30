"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useContext, useEffect, useState, type ReactNode } from "react";
import { Maximize, Minimize } from "lucide-react";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import { ReplayControls } from "@/components/data/ReplayControls";
import { CalibrationProvider } from "@/components/calibration/Provider";
import { usePreference } from "@/components/settings/preferences";
import { TooltipLayer } from "./TooltipLayer";
import styles from "./AppShell.module.css";

const pages = [
  { url: "/", title: "机械臂状态" },
  { url: "/collection", title: "数据采集" },
  { url: "/calibration", title: "标定采集" },
  { url: "/data", title: "数据管理" },
  { url: "/models", title: "模型版本管理" },
  { url: "/inference", title: "模型推理" },
  { url: "/logs", title: "程序日志" },
  { url: "/settings", title: "设置" },
];

function Clock() {
  const utc = usePreference("time") === "utc";
  const [now, setNow] = useState<Date>();
  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  const formatted = now?.toLocaleString("sv-SE", {
    timeZone: utc ? "UTC" : undefined,
  });
  return (
    <time className={styles.clock} dateTime={now?.toISOString()}>
      <span>{formatted?.slice(0, 10)}</span>
      {formatted?.slice(11)}
      {utc ? " UTC" : ""}
    </time>
  );
}

function Fullscreen() {
  const [full, setFull] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    function update() {
      setHidden(!document.fullscreenEnabled);
      setFull(!!document.fullscreenElement);
    }
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  if (hidden) return null;
  const title = full ? "退出全屏" : "进入全屏";
  return (
    <button
      className={styles.iconButton}
      aria-label={title}
      data-tooltip={title}
      onClick={() => {
        const toggle = document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen();
        toggle.catch(() => setHidden(true));
      }}
    >
      {full ? <Minimize size={18} /> : <Maximize size={18} />}
    </button>
  );
}

export function AppShell({
  children,
  localDemo = false,
}: {
  children: ReactNode;
  localDemo?: boolean;
}) {
  const path = usePathname();
  const connected = useContext(LiveArmContext);
  const live = connected && path === "/";
  const collecting = connected && path === "/collection";
  const pose = connected && path === "/calibration";
  const inData = path === "/data" || path.startsWith("/data/");
  const recordings = connected && inData;
  const calibrating = connected && path === "/settings";
  const logs = connected && path === "/logs";
  const current = pages.find((page) => page.url === path);
  const showSky = usePreference("sky") === "show";
  return (
    <>
      <TooltipLayer key={path} />
      {showSky && <div className={styles.sky} aria-hidden="true" />}
      <header className={styles.bar}>
        <div className={styles.top}>
          <div className={styles.brand}>
            <Image src="/icon.svg" width={36} height={36} alt="" unoptimized />
            <span>
              VLA <span>DataPanel</span>
            </span>
          </div>
          <nav className={styles.nav} aria-label="主导航">
            {pages.map(({ url, title }) => (
              <Link
                key={url}
                href={url}
                aria-current={
                  (inData ? "/data" : path) === url ? "page" : undefined
                }
              >
                <span>{title}</span>
              </Link>
            ))}
          </nav>
          <div className={styles.tools}>
            <button popoverTarget="source-info" className={styles.demo}>
              {collecting || calibrating || recordings || pose
                ? "现场模式"
                : live || logs
                  ? "实时只读"
                  : "演示模式"}
            </button>
            <div className={styles.info} popover="auto" id="source-info">
              {pose
                ? "标定采集会控制真实左臂和左爪。切换页面不会停止任务。"
                : recordings
                  ? "Replay 会控制真实左臂和夹爪。删除会永久移除设备上的原始图像和关节数据。"
                  : calibrating
                    ? "显示偏好保存在当前浏览器。自动标定会驱动真实左夹爪，标定参数保存到 DataCenter。"
                    : collecting
                      ? "已配置 VLA-DataCenter。回 HOME 和影子模式会控制真实机械臂，采集数据保存在设备端。"
                      : logs
                        ? "只读查看本机 DataCenter 和 DataPanel 的服务日志。暂停刷新不会停止程序运行。"
                        : live
                          ? "自动监听关节反馈，手动刷新时查询电机参数。不申请控制权或发送运动指令。"
                          : "当前使用本地样例，未连接真实设备，也不会向机械臂发送指令。"}
            </div>
            <Clock />
            <Fullscreen />
          </div>
        </div>
      </header>
      <CalibrationProvider localDemo={localDemo}>
        <ReplayControls inData={inData}>
          <main className={styles.main}>
            {current &&
              path !== "/" &&
              path !== "/collection" &&
              path !== "/calibration" && (
                <h1 className={styles.heading}>{current.title}</h1>
              )}
            {children}
          </main>
        </ReplayControls>
      </CalibrationProvider>
    </>
  );
}
