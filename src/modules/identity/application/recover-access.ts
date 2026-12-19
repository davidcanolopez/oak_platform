import { emitStructuredLog } from "@/modules/audit-observability";
import {
  type NeutralAuthNoticeResponse,
  PasswordRecoveryRequestSchema,
} from "@/shared/contracts/auth";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import { NEUTRAL_RECOVER_NOTICE_ES } from "../domain/auth-errors";
import {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  type AuthRateLimiter,
  hashRateLimitIdentifier,
} from "../infrastructure/rate-limiter";
import type { AuthGateway } from "../infrastructure/supabase-ssr-auth-gateway";
import type { IdentityUserRepository } from "../infrastructure/user-repository";

export interface RecoverAccessDependencies {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly appUrl: string;
  readonly nowUtc?: Date;
}

export async function requestPasswordRecovery(
  rawInput: unknown,
  deps: RecoverAccessDependencies,
): Promise<NeutralAuthNoticeResponse> {
  const nowUtc = deps.nowUtc ?? new Date();
  const nowIso = nowUtc.toISOString();

  const input = parseSchemaOrThrow(PasswordRecoveryRequestSchema, rawInput);
  const normalizedEmail = input.email.trim().toLowerCase();
  const rateLimitKey = `${deps.clientIp}:${hashRateLimitIdentifier(normalizedEmail)}`;

  assertAuthRateLimit(deps.rateLimiter, rateLimitKey, AUTH_RATE_LIMIT_POLICIES.RECOVER);

  const redirectTo = `${deps.appUrl.replace(/\/+$/, "")}/entrar`;
  await deps.authGateway.resetPasswordForEmail({
    email: normalizedEmail,
    redirectTo,
  });

  const sessionUser = await deps.authGateway.getSessionUser().catch(() => null);
  if (sessionUser) {
    const profile = await deps.userRepository
      .findActorProfileByUserId(sessionUser.userId)
      .catch(() => null);
    if (profile) {
      await deps.userRepository
        .recordRecoveryAudit({
          userId: profile.userId,
          platformRole: profile.platformRole,
          correlationId: deps.correlationId,
          nowUtc: nowIso,
        })
        .catch(() => undefined);
    }
  }

  emitStructuredLog({
    level: "info",
    event: "auth.recover.accepted",
    correlationId: deps.correlationId,
    timestampUtc: nowIso,
    metadataSafe: {
      route: "/api/v1/auth/recover",
      statusCode: 202,
    },
  });

  return {
    status: "ACCEPTED_NEUTRAL",
    messageEs: NEUTRAL_RECOVER_NOTICE_ES,
  };
}
