import { recordingsRequest } from "@/lib/server/recordings";

export async function GET(
  request: Request,
  context: RouteContext<"/api/v1/recordings/[id]">,
) {
  const { id } = await context.params;
  return recordingsRequest(request, "detail", id);
}

export async function DELETE(
  request: Request,
  context: RouteContext<"/api/v1/recordings/[id]">,
) {
  const { id } = await context.params;
  return recordingsRequest(request, "delete", id);
}
