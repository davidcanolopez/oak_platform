import { NextResponse } from "next/server";
import { executeExportEventParticipantsCsvRoute } from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ eventId: string }> },
): Promise<NextResponse> {
  const { eventId } = await context.params;
  const result = await executeExportEventParticipantsCsvRoute(request, eventId);

  if (result.kind === "csv") {
    return new NextResponse(result.stream, {
      status: result.status,
      headers: result.headers,
    });
  }

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
