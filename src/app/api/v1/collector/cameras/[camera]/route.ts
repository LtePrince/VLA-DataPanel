import { collectorStream } from "@/lib/server/collectorStream";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/collector/cameras/[camera]">,
) {
  const { camera } = await context.params;
  return collectorStream(request, camera);
}
