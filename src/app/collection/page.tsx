import type { Metadata } from "next";
import { CaptureWorkspace } from "@/components/collection/CaptureWorkspace";

export const metadata: Metadata = { title: "数据采集" };

export default function CollectionPage() {
  return <CaptureWorkspace />;
}
