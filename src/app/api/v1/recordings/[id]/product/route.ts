import { recordingsRequest } from "@/lib/server/recordings";

export async function PUT(
  request: Request,
  context: RouteContext<"/api/v1/recordings/[id]/product">,
) {
  const { id } = await context.params;
  return recordingsRequest(request, "product", id);
}
