import { notFound } from "next/navigation";
import { RecordingDetail } from "@/components/data/RecordingDetail";
import { isSessionId } from "@/lib/recordings";

export const metadata = { title: "数据详情" };

export default async function RecordingPage({
  params,
}: PageProps<"/data/[id]">) {
  const { id } = await params;
  if (!isSessionId(id)) notFound();
  return <RecordingDetail key={id} id={id} />;
}
