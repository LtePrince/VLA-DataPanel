import { collectorSnapshot } from "@/lib/server/collectorStream";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/collector/cameras/[camera]/snapshot">,
) {
  const { camera } = await context.params;
  return collectorSnapshot(request, camera);
}
