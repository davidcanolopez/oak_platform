import { NextResponse } from "next/server";
import { executeOrganizationRoute, inviteOrganizationMember } from "@/modules/organization";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ organizationId: string }> },
): Promise<NextResponse> {
  const { organizationId } = await context.params;
  const result = await executeOrganizationRoute(request, {
    requireSameOrigin: true,
    parseJsonBody: true,
    successStatus: 201,
    run: (ctx, body) => inviteOrganizationMember(organizationId, body, ctx),
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
