import { NextResponse } from "next/server";
import { executeOrganizationRoute, reinviteRevokedMember } from "@/modules/organization";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ organizationId: string; membershipId: string }> },
): Promise<NextResponse> {
  const { organizationId, membershipId } = await context.params;
  const result = await executeOrganizationRoute(request, {
    requireSameOrigin: true,
    parseJsonBody: true,
    successStatus: 200,
    run: (ctx, body) => reinviteRevokedMember(organizationId, membershipId, body, ctx),
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
