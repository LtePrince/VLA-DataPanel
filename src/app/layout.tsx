import { connection } from "next/server";
import { LiveArmContext } from "@/components/arm/LiveArmContext";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VLA DataPanel", template: "%s · VLA DataPanel" },
  description: "机械臂状态、机器人示范数据采集与管理、模型版本与推理工作台",
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  await connection();
  const live = Boolean(process.env.DATACENTER_BACKEND_URL?.trim());
  return (
    <html lang="zh-CN">
      <body>
        <LiveArmContext value={live}>
          <AppShell
            localDemo={Boolean(!live && process.env.CALIBRATION_DEMO_URL)}
          >
            {children}
          </AppShell>
        </LiveArmContext>
      </body>
    </html>
  );
}
