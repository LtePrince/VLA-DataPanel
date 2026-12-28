import { recordingsRequest } from "@/lib/server/recordings";

export function GET(request: Request) {
  return recordingsRequest(request, "list");
}
