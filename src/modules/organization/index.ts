import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import {
  assertSameOriginMutation,
  extractClientIp,
  getActorContextFromRequest,
  getDefaultAuthRateLimiter,
  type ActorContext,
  type AuthRateLimiter,
  type IdentityRuntimeOverrides,
} from "@/modules/identity";
import { createOakErrorEnvelope, toOakErrorEnvelope } from "@/shared/contracts/http-errors";
import { getPublicEnv } from "@/shared/public-env";
import type { InvitationDispatcher } from "./application/invite-member";
import {
  OrganizationDomainError,
  orgMalformedRequestError,
  orgMethodNotAllowedError,
  orgUnsupportedMediaTypeError,
} from "./domain/organization-errors";
import {
  createPgOrganizationRepository,
  type OrganizationRepository,
} from "./infrastructure/organization-repository";

export {
  isOrganizationActive,
  ORGANIZATION_STATUSES,
  toPublicOrganizationSummary,
  type Organization,
  type OrganizationStatus,
  type PublicOrganizationSummary,
} from "./domain/organization";
export {
  assertCanActivateMembershipDirectly,
  assertCanChangeOrgRole,
  canVerifiedActorAcceptInvitedEmail,
  computeInvitationExpiresAtUtc,
  constantTimeHexEqual,
  createInvitedMembership,
  INVITATION_TTL_HOURS,
  INVITATION_TTL_MS,
  isInvitationExpired,
  isValidEmailFormat,
  isValidOrgRole,
  isValidSha256Hex,
  MEMBERSHIP_STATUSES,
  normalizeEmail,
  SHA256_HEX_REGEX,
  toMembershipSummary,
  transitionAcceptInvitation,
  transitionReinviteRevokedMembership,
  transitionRevokeMembership,
  type AcceptInvitationTransitionInput,
  type ActorEmailVerificationSnapshot,
  type CreateInvitedMembershipInput,
  type MembershipStatus,
  type OrganizationMembership,
  type OrganizationMembershipSummary,
  type ReinviteMembershipTransitionInput,
  type RevokeMembershipTransitionInput,
} from "./domain/membership";
export {
  alreadyActiveOrgMemberError,
  duplicateOpenInvitationError,
  invitationEmailMismatchForbiddenError,
  invitationExpiredOrConsumedError,
  lastOrgOwnerCannotBeRemovedError,
  membershipReinviteRequiredError,
  membershipStateConflictError,
  OrganizationDomainError,
  orgForbiddenError,
  orgForbiddenOriginError,
  orgMalformedRequestError,
  orgMethodNotAllowedError,
  orgNotFoundError,
  orgRateLimitExceededError,
  orgUnauthorizedError,
  orgUnsupportedMediaTypeError,
  orgValidationFailedError,
  type OrganizationDomainErrorOptions,
  type OrganizationFieldError,
} from "./domain/organization-errors";
export {
  assertCanAcceptInvitation,
  assertProSpaceEligibleActor,
  authorizeOrgAction,
  hasOrgPermission,
  ORG_PERMISSIONS,
  type AuthorizeOrgActionOptions,
  type ExplicitMembershipSnapshot,
  type OrgPermission,
} from "./domain/rbac-policy";
export {
  acceptOrganizationInvitation,
  consumeInviteAcceptIpRateLimit,
  INVITE_ACCEPT_RATE_LIMIT,
  type AcceptInvitationDependencies,
} from "./application/accept-invitation";
export {
  inviteOrganizationMember,
  PRO_WRITE_RATE_LIMIT,
  type InvitationDispatcher,
  type InvitationDispatchPayload,
  type InviteMemberDependencies,
} from "./application/invite-member";
export {
  getPublicOrganizationSummary,
  listActiveOrganizations,
  listOrganizationMembers,
  PRO_READ_RATE_LIMIT,
  type ListActiveOrganizationsDependencies,
  type ListOrganizationMembersDependencies,
} from "./application/list-active-organizations";
export {
  reinviteRevokedMember,
  type ReinviteMemberDependencies,
} from "./application/reinvite-member";
export {
  assertOrgPermission,
  requireOrgMembership,
  type RequireOrgMembershipDependencies,
} from "./application/require-org-membership";
export {
  expireStaleInvitations,
  revokeOrganizationMember,
  type ExpireInvitationsDependencies,
  type RevokeMemberDependencies,
} from "./application/revoke-member";
export {
  createPgOrganizationRepository,
  generateInvitationToken,
  hashInvitationTokenSha256,
  verifyInvitationTokenHashConstantTime,
  type AcceptInvitationInput,
  type CreateInvitationInput,
  type ExpireStaleInvitationsInput,
  type OrganizationMemberPage,
  type OrganizationRepository,
  type ReinviteMembershipInput,
  type RevokeMembershipInput,
} from "./infrastructure/organization-repository";

export interface OrganizationRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly organizationRepository?: OrganizationRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly invitationDispatcher?: InvitationDispatcher;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
}

export interface OrganizationRouteContext {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly invitationDispatcher?: InvitationDispatcher;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly appUrl: string;
  readonly nowUtc: Date;
}

export interface OrganizationRouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

export type OrganizationBodyFormat = "none" | "json" | "json-or-form";

export interface ExecuteOrganizationRouteOptions {
  readonly requireSameOrigin: boolean;
  readonly parseJsonBody: boolean;
  readonly bodyFormat?: OrganizationBodyFormat;
  readonly preAuthRateLimit?: (rateLimiter: AuthRateLimiter, clientIp: string) => void;
  readonly successStatus: number;
  readonly overrides?: OrganizationRuntimeOverrides;
  readonly run: (ctx: OrganizationRouteContext, body: unknown) => Promise<unknown>;
}

const MAX_ORG_BODY_BYTES = 8_192;
const MAX_FORM_FIELDS = 16;
const FORBIDDEN_FORM_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function mapOrganizationError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof OrganizationDomainError) {
    const envelope = createOakErrorEnvelope({
      code: error.code,
      httpStatus: error.httpStatus,
      messageKey: error.messageKey,
      userMessageEs: error.userMessageEs,
      correlationId,
      fieldErrors: error.fieldErrors,
    });
    return {
      httpStatus: error.httpStatus,
      envelope,
      retryAfterSeconds: error.retryAfterSeconds,
    };
  }
  return toOakErrorEnvelope(error, correlationId);
}

async function readBoundedBodyText(request: Request): Promise<string> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength.trim());
    if (!Number.isNaN(parsedLength) && parsedLength > MAX_ORG_BODY_BYTES) {
      throw orgMalformedRequestError();
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw orgMalformedRequestError();
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_ORG_BODY_BYTES) {
    throw orgMalformedRequestError();
  }

  if (rawText.trim().length === 0) {
    throw orgMalformedRequestError();
  }

  return rawText;
}

function parseJsonText(rawText: string): unknown {
  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw orgMalformedRequestError();
  }
}

function decodeFormComponent(segment: string): string {
  try {
    return decodeURIComponent(segment.replace(/\+/g, " "));
  } catch {
    throw orgMalformedRequestError();
  }
}

function parseFormUrlEncodedText(rawText: string): Record<string, string> {
  const pairs = rawText.split("&");
  if (pairs.length > MAX_FORM_FIELDS) {
    throw orgMalformedRequestError();
  }

  const seenKeys = new Set<string>();
  const payload: Record<string, string> = {};

  for (const pair of pairs) {
    if (pair.length === 0) {
      throw orgMalformedRequestError();
    }
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) {
      throw orgMalformedRequestError();
    }
    const rawKey = pair.slice(0, eqIndex);
    const rawValue = pair.slice(eqIndex + 1);
    const key = decodeFormComponent(rawKey);
    if (key.trim().length === 0 || FORBIDDEN_FORM_KEYS.has(key) || seenKeys.has(key)) {
      throw orgMalformedRequestError();
    }
    seenKeys.add(key);
    const value = decodeFormComponent(rawValue);
    Object.defineProperty(payload, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return payload;
}

async function parseOrganizationRequestBody(
  request: Request,
  format: Exclude<OrganizationBodyFormat, "none">,
): Promise<unknown> {
  const rawContentType = request.headers.get("content-type") ?? "";
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";

  if (format === "json") {
    if (mediaType !== "" && mediaType !== "application/json" && mediaType !== "text/plain") {
      throw orgUnsupportedMediaTypeError();
    }
    const rawText = await readBoundedBodyText(request);
    return parseJsonText(rawText);
  }

  if (mediaType === "application/json") {
    const rawText = await readBoundedBodyText(request);
    return parseJsonText(rawText);
  }

  if (mediaType === "application/x-www-form-urlencoded") {
    const rawText = await readBoundedBodyText(request);
    return parseFormUrlEncodedText(rawText);
  }

  throw orgUnsupportedMediaTypeError();
}

export async function executeOrganizationRoute(
  request: Request,
  options: ExecuteOrganizationRouteOptions,
): Promise<OrganizationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders: Record<string, string> = {
    "Cache-Control": "no-store",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };

  try {
    const appUrl = options.overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;

    if (options.requireSameOrigin) {
      assertSameOriginMutation(request, {
        allowedOrigin: appUrl,
        appEnv: options.overrides?.appEnv,
      });
    }

    const rateLimiter = options.overrides?.rateLimiter ?? getDefaultAuthRateLimiter();
    const clientIp = extractClientIp(request.headers);
    if (options.preAuthRateLimit) {
      options.preAuthRateLimit(rateLimiter, clientIp);
    }

    const resolvedBodyFormat: OrganizationBodyFormat =
      options.bodyFormat ?? (options.parseJsonBody ? "json" : "none");
    const parsedBody =
      resolvedBodyFormat === "none"
        ? undefined
        : await parseOrganizationRequestBody(request, resolvedBodyFormat);
    const actor =
      options.overrides?.actor ??
      (await getActorContextFromRequest(request, options.overrides?.identityOverrides));
    const organizationRepository =
      options.overrides?.organizationRepository ?? createPgOrganizationRepository();
    const nowUtc = options.overrides?.nowUtc ?? new Date();

    const responseBody = await options.run(
      {
        actor,
        organizationRepository,
        rateLimiter,
        invitationDispatcher: options.overrides?.invitationDispatcher,
        clientIp,
        correlationId,
        appUrl,
        nowUtc,
      },
      parsedBody,
    );

    return {
      status: options.successStatus,
      body: responseBody,
      headers: baseHeaders,
    };
  } catch (error) {
    const mapped = mapOrganizationError(error, correlationId);
    if (mapped.httpStatus >= 500) {
      emitStructuredLog({
        level: "error",
        event: "organization.route.internal_error",
        correlationId,
        metadataSafe: {
          statusCode: mapped.httpStatus,
          code: mapped.envelope.code,
        },
      });
    }

    return {
      status: mapped.httpStatus,
      body: mapped.envelope,
      headers: {
        ...baseHeaders,
        ...(mapped.retryAfterSeconds !== undefined
          ? { "Retry-After": String(mapped.retryAfterSeconds) }
          : {}),
      },
    };
  }
}

export function createMethodNotAllowedPostOnlyResult(request: Request): OrganizationRouteResult {
  const correlationId = resolveCorrelationId(request.headers);
  const error = orgMethodNotAllowedError();
  const envelope = createOakErrorEnvelope({
    code: error.code,
    httpStatus: error.httpStatus,
    messageKey: error.messageKey,
    userMessageEs: error.userMessageEs,
    correlationId,
  });

  return {
    status: 405,
    body: envelope,
    headers: {
      Allow: "POST",
      "Cache-Control": "no-store",
      [CORRELATION_ID_HEADER]: correlationId,
      [CORRELATION_ID_ALIAS_HEADER]: correlationId,
    },
  };
}
