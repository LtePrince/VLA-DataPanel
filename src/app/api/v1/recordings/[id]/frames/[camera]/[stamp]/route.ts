import { recordingsRequest } from "@/lib/server/recordings";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/recordings/[id]/frames/[camera]/[stamp]">,
) {
  const { id, camera, stamp } = await context.params;
  return recordingsRequest(request, "frame", id, { camera, stamp });
}
