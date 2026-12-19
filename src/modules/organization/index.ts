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

export interface ExecuteOrganizationRouteOptions {
  readonly requireSameOrigin: boolean;
  readonly parseJsonBody: boolean;
  readonly successStatus: number;
  readonly overrides?: OrganizationRuntimeOverrides;
  readonly run: (ctx: OrganizationRouteContext, body: unknown) => Promise<unknown>;
}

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

async function parseJsonPayload(request: Request): Promise<unknown> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw orgMalformedRequestError();
  }

  if (rawText.trim().length === 0) {
    throw orgMalformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw orgMalformedRequestError();
  }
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

    const parsedBody = options.parseJsonBody ? await parseJsonPayload(request) : undefined;
    const actor =
      options.overrides?.actor ??
      (await getActorContextFromRequest(request, options.overrides?.identityOverrides));
    const organizationRepository =
      options.overrides?.organizationRepository ?? createPgOrganizationRepository();
    const rateLimiter = options.overrides?.rateLimiter ?? getDefaultAuthRateLimiter();
    const clientIp = extractClientIp(request.headers);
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
