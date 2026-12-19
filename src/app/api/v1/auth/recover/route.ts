import { NextResponse } from "next/server";
import { executeIdentityRoute, requestPasswordRecovery } from "@/modules/identity";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const result = await executeIdentityRoute(request, {
    requireSameOrigin: true,
    parseJsonBody: true,
    successStatus: 202,
    run: (ctx, body) => requestPasswordRecovery(body, ctx),
  });

  const response = NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
  result.applyCookies(response);
  return response;
}
