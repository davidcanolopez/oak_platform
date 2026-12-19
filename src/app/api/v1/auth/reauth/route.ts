import { NextResponse } from "next/server";
import { executeIdentityRoute, reauthenticateSession } from "@/modules/identity";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const result = await executeIdentityRoute(request, {
    requireSameOrigin: true,
    parseJsonBody: true,
    successStatus: 200,
    run: (ctx, body) => reauthenticateSession(body, ctx),
  });

  const response = NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
  result.applyCookies(response);
  return response;
}
