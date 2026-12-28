import { recordingsRequest } from "@/lib/server/recordings";

export function POST(request: Request) {
  return recordingsRequest(request, "download");
}
