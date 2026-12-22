import type { Metadata } from "next";
import { CollectionPanel } from "@/components/collection/CollectionPanel";

export const metadata: Metadata = { title: "数据采集" };

export default function CollectionPage() {
  return <CollectionPanel />;
}
