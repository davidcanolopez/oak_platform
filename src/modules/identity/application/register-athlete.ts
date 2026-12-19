import { emitStructuredLog } from "@/modules/audit-observability";
import {
  type NeutralAuthNoticeResponse,
  RegisterAthleteRequestSchema,
} from "@/shared/contracts/auth";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  forbiddenAlreadyAuthenticatedError,
  NEUTRAL_REGISTER_NOTICE_ES,
} from "../domain/auth-errors";
import { DEFAULT_SAFE_RETURN_TO, resolveSafeInternalReturnTo } from "../domain/return-to";
import {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  type AuthRateLimiter,
} from "../infrastructure/rate-limiter";
import type { AuthGateway } from "../infrastructure/supabase-ssr-auth-gateway";
import type { IdentityUserRepository } from "../infrastructure/user-repository";

export interface RegisterAthleteDependencies {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly appUrl: string;
  readonly nowUtc?: Date;
}

export async function registerAthleteAccount(
  rawInput: unknown,
  deps: RegisterAthleteDependencies,
): Promise<NeutralAuthNoticeResponse> {
  const nowUtc = deps.nowUtc ?? new Date();
  const nowIso = nowUtc.toISOString();

  assertAuthRateLimit(deps.rateLimiter, deps.clientIp, AUTH_RATE_LIMIT_POLICIES.REGISTER);

  const existingSession = await deps.authGateway.getSessionUser();
  if (existingSession) {
    throw forbiddenAlreadyAuthenticatedError();
  }

  const input = parseSchemaOrThrow(RegisterAthleteRequestSchema, rawInput);
  const safeReturnTo = resolveSafeInternalReturnTo(input.returnTo, DEFAULT_SAFE_RETURN_TO);
  const normalizedEmail = input.email.trim().toLowerCase();
  const emailRedirectTo = `${deps.appUrl.replace(/\/+$/, "")}/entrar?returnTo=${encodeURIComponent(safeReturnTo)}`;

  const signUpResult = await deps.authGateway.signUp({
    email: normalizedEmail,
    password: input.password,
    emailRedirectTo,
  });

  if (signUpResult.kind === "created") {
    await deps.userRepository.recordUserRegistrationAndConsent({
      userId: signUpResult.userId,
      email: normalizedEmail,
      emailVerifiedAtUtc: signUpResult.emailVerifiedAtUtc,
      privacyConsentVersion: input.privacyConsentVersion,
      evidenceContext: `registration:web:correlation=${deps.correlationId}`,
      correlationId: deps.correlationId,
      nowUtc: nowIso,
    });
  }

  emitStructuredLog({
    level: "info",
    event: "auth.register.accepted",
    correlationId: deps.correlationId,
    timestampUtc: nowIso,
    metadataSafe: {
      route: "/api/v1/auth/register",
      statusCode: 202,
    },
  });

  return {
    status: "ACCEPTED_NEUTRAL",
    messageEs: NEUTRAL_REGISTER_NOTICE_ES,
    safeReturnTo,
  };
}
