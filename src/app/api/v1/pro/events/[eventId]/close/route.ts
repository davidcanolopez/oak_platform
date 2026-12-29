import { NextResponse } from "next/server";
import { executeCloseEventRegistrationsRoute } from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
): Promise<NextResponse> {
  const { eventId } = await context.params;
  const result = await executeCloseEventRegistrationsRoute(request, eventId);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
