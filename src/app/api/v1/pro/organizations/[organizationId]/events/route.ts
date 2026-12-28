import { NextResponse } from "next/server";
import {
  executeCreateEventDraftRoute,
  executeListOrganizationEventsRoute,
} from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
): Promise<NextResponse> {
  const { organizationId } = await context.params;
  const result = await executeListOrganizationEventsRoute(request, organizationId);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
): Promise<NextResponse> {
  const { organizationId } = await context.params;
  const result = await executeCreateEventDraftRoute(request, organizationId);

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
