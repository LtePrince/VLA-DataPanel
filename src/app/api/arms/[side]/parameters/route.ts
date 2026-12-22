import { queryRoute } from "@/lib/server/query";

export async function POST(
  request: Request,
  context: RouteContext<"/api/arms/[side]/parameters">,
) {
  const { side } = await context.params;
  if (side !== "left" && side !== "right")
    return Response.json(
      { error: "机械臂必须为 left 或 right" },
      { status: 400 },
    );
  return queryRoute(side === "left" ? "leftParameters" : "rightParameters")(
    request,
  );
}
