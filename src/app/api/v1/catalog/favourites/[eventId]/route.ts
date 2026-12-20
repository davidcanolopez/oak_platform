import { NextResponse } from "next/server";
import { executeAddFavouriteRoute, executeRemoveFavouriteRoute } from "@/modules/catalog";

export const dynamic = "force-dynamic";

export async function PUT(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
): Promise<NextResponse> {
  const { eventId } = await context.params;
  const result = await executeAddFavouriteRoute(request, eventId);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
): Promise<NextResponse> {
  const { eventId } = await context.params;
  const result = await executeRemoveFavouriteRoute(request, eventId);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
