import { Suspense } from "react";
import { InferenceSample } from "@/components/inference/InferenceSample";

export const metadata = { title: "模型推理" };

export default function InferencePage() {
  return (
    <Suspense fallback={<p>正在载入样例…</p>}>
      <InferenceSample />
    </Suspense>
  );
}
