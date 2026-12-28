import { recordingsRequest } from "@/lib/server/recordings";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/recordings/[id]/playback">,
) {
  const { id } = await context.params;
  return recordingsRequest(request, "playback", id);
}
