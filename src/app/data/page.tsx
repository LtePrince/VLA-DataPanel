import { Suspense } from "react";
import { DataWorkspace } from "@/components/data/DataWorkspace";

export const metadata = { title: "数据管理" };

export default function DataPage() {
  return (
    <Suspense fallback={<p>正在加载数据…</p>}>
      <DataWorkspace />
    </Suspense>
  );
}
