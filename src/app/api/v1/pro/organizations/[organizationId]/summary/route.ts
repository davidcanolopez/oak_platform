import { NextResponse } from "next/server";
import { executeGetOrganizerWorkspaceSummaryRoute } from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
): Promise<NextResponse> {
  const { organizationId } = await context.params;
  const result = await executeGetOrganizerWorkspaceSummaryRoute(request, organizationId);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
