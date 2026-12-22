"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Maximize, Minimize } from "lucide-react";
import { usePreference } from "@/components/settings/preferences";
import styles from "./AppShell.module.css";

const pages = [
  { url: "/", title: "机械臂状态" },
  { url: "/collection", title: "数据采集" },
  { url: "/data", title: "数据管理" },
  { url: "/models", title: "模型版本管理" },
  { url: "/inference", title: "模型推理" },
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
      title={title}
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

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const current = pages.find((page) => page.url === path);
  const showSky = usePreference("sky") === "show";
  return (
    <>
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
                aria-current={path === url ? "page" : undefined}
              >
                <span>{title}</span>
              </Link>
            ))}
          </nav>
          <div className={styles.tools}>
            <button popoverTarget="demo-info" className={styles.demo}>
              演示模式
            </button>
            <div className={styles.info} popover="auto" id="demo-info">
              当前使用本地样例，未连接真实设备，也不会向机械臂发送指令。
            </div>
            <Clock />
            <Fullscreen />
          </div>
        </div>
      </header>
      <main className={styles.main}>
        {current && path !== "/" && (
          <h1 className={styles.heading}>{current.title}</h1>
        )}
        {children}
      </main>
    </>
  );
}
