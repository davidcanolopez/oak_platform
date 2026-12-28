import { NextResponse } from "next/server";
import { executeGetOrganizerEventPreviewRoute } from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
): Promise<NextResponse> {
  const { eventId } = await context.params;
  const result = await executeGetOrganizerEventPreviewRoute(request, eventId);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
