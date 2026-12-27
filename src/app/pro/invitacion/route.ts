import { NextResponse } from "next/server";
import {
  acceptOrganizationInvitation,
  consumeInviteAcceptIpRateLimit,
  createMethodNotAllowedPostOnlyResult,
  executeOrganizationRoute,
} from "@/modules/organization";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const result = createMethodNotAllowedPostOnlyResult(request);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const result = await executeOrganizationRoute(request, {
    requireSameOrigin: true,
    parseJsonBody: false,
    bodyFormat: "json-or-form",
    preAuthRateLimit: consumeInviteAcceptIpRateLimit,
    successStatus: 200,
    run: (ctx, body) => acceptOrganizationInvitation(body, ctx),
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
