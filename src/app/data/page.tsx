import { Suspense } from "react";
import { BatchExplorer } from "@/components/data/BatchExplorer";

export const metadata = { title: "数据管理" };

export default function DataPage() {
  return (
    <Suspense fallback={<p>正在加载批次…</p>}>
      <BatchExplorer />
    </Suspense>
  );
}
