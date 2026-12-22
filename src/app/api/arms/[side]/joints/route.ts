import { queryRoute } from "@/lib/server/query";

export async function GET(
  request: Request,
  context: RouteContext<"/api/arms/[side]/joints">,
) {
  const { side } = await context.params;
  if (side !== "left" && side !== "right")
    return Response.json(
      { error: "机械臂必须为 left 或 right" },
      { status: 400 },
    );
  return queryRoute(side === "left" ? "leftJoints" : "rightJoints")(request);
}
