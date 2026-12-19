import { NextResponse } from "next/server";
import {
  executeIdentityRoute,
  getCurrentActorSession,
  toActorSessionProjection,
} from "@/modules/identity";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const result = await executeIdentityRoute(request, {
    requireSameOrigin: false,
    parseJsonBody: false,
    successStatus: 200,
    run: async (ctx) => {
      const actor = await getCurrentActorSession({
        authGateway: ctx.authGateway,
        userRepository: ctx.userRepository,
        rateLimiter: ctx.rateLimiter,
        clientIp: ctx.clientIp,
        enforceRateLimit: true,
        nowUtc: ctx.nowUtc,
      });
      return toActorSessionProjection(actor);
    },
  });

  const response = NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
  result.applyCookies(response);
  return response;
}
