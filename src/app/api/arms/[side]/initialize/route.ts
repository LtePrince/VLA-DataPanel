import { postArm } from "@/lib/server/postArm";

export async function POST(
  request: Request,
  context: RouteContext<"/api/arms/[side]/initialize">,
) {
  const { side } = await context.params;
  return postArm(request, side, "initialize");
}
