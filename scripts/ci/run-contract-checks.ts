import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import seedData from "../../data/fixtures/oak-seed.v1.json";
import { validateSyntheticDataset } from "../../data/fixtures/schema";
import { FORBIDDEN_AUDIT_METADATA_KEYS } from "../../src/modules/audit-observability";
import { ORG_ROLES } from "../../src/modules/identity/domain/actor";
import { validateSafeInternalReturnTo } from "../../src/modules/identity/domain/return-to";
import { MEMBERSHIP_STATUSES } from "../../src/modules/organization/domain/membership";
import {
  CATALOG_ALLOWED_QUERY_PARAMS,
  CATALOG_DISTANCE_BUCKETS,
  CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS,
  CATALOG_MAX_DISTANCE_KM,
  CATALOG_MIN_DISTANCE_KM,
  CATALOG_QUERY_MAX_LENGTH,
  CATALOG_SORT_ORDERS,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  DEFAULT_CATALOG_SORT_ORDER,
  DISCIPLINES,
  EVENT_LEVELS,
  EVENT_STATUSES,
  MADRID_MUNICIPALITIES_NORMALIZED,
  MAX_CATALOG_PAGE_SIZE,
  PUBLIC_EVENT_DETAIL_STATUSES,
  REGISTRATION_BLOCKED_REASONS,
} from "../../src/modules/catalog/domain/catalog";
import {
  ActorSessionResponseSchema,
  LoginPasswordRequestSchema,
  LoginSuccessResponseSchema,
  LogoutResponseSchema,
  NeutralAuthNoticeResponseSchema,
  PasswordRecoveryRequestSchema,
  RegisterAthleteRequestSchema,
} from "../../src/shared/contracts/auth";
import {
  EventMediaDtoSchema,
  EventSlugPathParamSchema,
  FavouriteEventIdPathParamSchema,
  FavouriteListQuerySchema,
  FavouriteListResponseSchema,
  FavouriteToggleResponseSchema,
  PublicCatalogPaginationQuerySchema,
  PublicCatalogSearchQuerySchema,
  PublicCatalogSearchResponseSchema,
  PublicEventDetailSchema,
  PublicEventSummarySchema,
  PublicModalityDtoSchema,
  PublicOrganizationDtoSchema,
  PublicPriceTierDtoSchema,
} from "../../src/shared/contracts/catalog";
import {
  OAK_ERROR_CODES,
  OakErrorEnvelopeSchema,
  OakHttpError,
  toOakErrorEnvelope,
} from "../../src/shared/contracts/http-errors";
import {
  AcceptInvitationRequestSchema,
  AcceptInvitationResponseSchema,
  InviteMemberRequestSchema,
  ProPaginationQuerySchema,
} from "../../src/shared/contracts/organization";
import { parseEnv } from "../../src/shared/env";

interface ContractCheckResult {
  readonly id: string;
  readonly control: string;
  readonly status: "PASS" | "FAIL";
  readonly details: string;
}

interface OpenApiParameter {
  readonly name?: string;
  readonly in?: string;
  readonly $ref?: string;
  readonly schema?: {
    readonly type?: string;
    readonly enum?: readonly string[];
    readonly default?: unknown;
    readonly minimum?: number;
    readonly maximum?: number;
    readonly maxLength?: number;
  };
}

interface OpenApiOperation {
  readonly operationId?: string;
  readonly parameters?: readonly OpenApiParameter[];
  readonly responses?: Record<string, { readonly $ref?: string }>;
  readonly "x-oak-slo"?: { readonly rateLimitPolicy?: string };
  readonly "x-oak-rbac"?: {
    readonly allowedRoles?: readonly string[];
    readonly deniedRoles?: readonly string[];
  };
}

interface OpenApiDocument {
  readonly openapi?: string;
  readonly "x-oak-contract-version"?: string;
  readonly "x-oak-d0-status"?: string;
  readonly "x-oak-d1-09-lock"?: string;
  readonly "x-oak-excluded-d0-capabilities"?: readonly string[];
  readonly paths?: Record<string, Record<string, OpenApiOperation>>;
  readonly components?: {
    readonly parameters?: Record<string, OpenApiParameter>;
    readonly schemas?: {
      readonly Discipline?: { readonly enum?: readonly string[] };
      readonly EventLevel?: { readonly enum?: readonly string[] };
      readonly EventStatus?: { readonly enum?: readonly string[] };
      readonly MadridMunicipality?: {
        readonly "x-oak-allowlist-count"?: number;
        readonly "x-oak-allowlist-normalized"?: readonly string[];
      };
      readonly PublicCatalogSearchResponse?: {
        readonly properties?: {
          readonly appliedFilters?: {
            readonly properties?: Record<string, unknown>;
          };
        };
        readonly example?: unknown;
      };
      readonly PublicEventDetail?: {
        readonly required?: readonly string[];
        readonly properties?: {
          readonly status?: { readonly enum?: readonly string[] };
          readonly registrationBlockedReason?: {
            readonly enum?: readonly (string | null)[];
          };
        };
        readonly example?: unknown;
      };
      readonly PublicOrganizationDto?: {
        readonly required?: readonly string[];
      };
      readonly PublicModalityDto?: {
        readonly required?: readonly string[];
      };
      readonly PublicPriceTierDto?: {
        readonly required?: readonly string[];
      };
      readonly EventMediaDto?: {
        readonly required?: readonly string[];
      };
      readonly FavouriteListResponse?: {
        readonly required?: readonly string[];
        readonly properties?: {
          readonly items?: { readonly maxItems?: number };
          readonly pagina?: { readonly minimum?: number };
          readonly pageSize?: { readonly minimum?: number; readonly maximum?: number };
        };
      };
      readonly FavouriteToggleResponse?: {
        readonly required?: readonly string[];
      };
      readonly SafeInternalReturnTo?: {
        readonly "x-oak-runtime-validation"?: Record<string, unknown>;
        readonly allOf?: readonly { readonly pattern?: string }[];
      };
    };
  };
}

interface EventsContractDocument {
  readonly "x-oak-contract-version"?: string;
  readonly "x-oak-event-catalog"?: readonly {
    readonly eventId?: string;
    readonly actorRole?: unknown;
  }[];
  readonly $defs?: {
    readonly PaymentStatus?: { readonly enum?: readonly string[] };
    readonly AuditLogEntry?: {
      readonly properties?: {
        readonly metadataSafe?: {
          readonly not?: {
            readonly anyOf?: readonly { readonly required?: readonly string[] }[];
          };
        };
      };
    };
  };
}

export interface ContractReportPayload {
  readonly token: "CONTRACT_TEST";
  readonly gate: "G3";
  readonly taskId: "P2-010";
  readonly status: "PASS" | "FAIL";
  readonly timestampUtc: string;
  readonly summary: {
    readonly passed: number;
    readonly failed: number;
    readonly total: number;
  };
  readonly checks: readonly ContractCheckResult[];
}

const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
const EXPECTED_ADMIN_ALLOWED_OPS = new Set<string>([
  "getSystemHealth",
  "loginWithPassword",
  "requestPasswordRecovery",
  "logoutSession",
  "getCurrentActorSession",
  "searchPublicEvents",
  "getPublicEventDetailBySlug",
  "supportLookupRegistrationByExactId",
]);

function parseReportArg(argv: readonly string[]): string {
  let reportPath = "reports/contract/fail-closed.json";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (!arg) {
      continue;
    }
    if (arg.startsWith("--report=")) {
      reportPath = arg.slice("--report=".length).trim();
    } else if (arg === "--report") {
      const next = argv.at(i + 1);
      if (!next) {
        throw new Error("Missing path after --report.");
      }
      reportPath = next.trim();
      i += 1;
    } else {
      throw new Error(`Invalid argument: ${arg}`);
    }
  }
  return reportPath;
}

function resolveInsideReports(rawPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, rawPath);
  const reportsRoot = path.resolve(repoRoot, "reports");
  const relative = path.relative(reportsRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative) || relative.length === 0) {
    throw new Error(`Report path must reside inside reports/: ${rawPath}`);
  }
  return resolved;
}

function readRepoUtf8(relPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, relPath);
  const relative = path.relative(repoRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing read outside repo root: ${relPath}`);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root.
  return fs.readFileSync(resolved, "utf8");
}

function computeFileSha256(relPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, relPath);
  const relative = path.relative(repoRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing hash outside repo root: ${relPath}`);
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root.
  const buffer = fs.readFileSync(resolved);
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function collectOperations(api: OpenApiDocument): {
  readonly path: string;
  readonly method: string;
  readonly op: OpenApiOperation;
}[] {
  const operations: { path: string; method: string; op: OpenApiOperation }[] = [];
  for (const [routePath, pathItem] of Object.entries(api.paths ?? {})) {
    const methodEntries = Object.entries(pathItem);
    for (const [method, operation] of methodEntries) {
      if ((HTTP_METHODS as readonly string[]).includes(method) && operation) {
        operations.push({ path: routePath, method, op: operation });
      }
    }
  }
  return operations;
}

function runCheck(id: string, control: string, fn: () => string): ContractCheckResult {
  try {
    return { id, control, status: "PASS", details: fn() };
  } catch (error) {
    return {
      id,
      control,
      status: "FAIL",
      details: error instanceof Error ? error.message : String(error),
    };
  }
}

export function evaluateContractChecks(): ContractReportPayload {
  const freezeDoc = readRepoUtf8("docs/agentic/CONTRACT_FREEZE_V1.md");
  const apiContractDoc = readRepoUtf8("docs/architecture/API_AND_EVENT_CONTRACTS.md");
  const apiDoc = JSON.parse(
    readRepoUtf8("docs/architecture/contracts/oak-api.v1.json"),
  ) as OpenApiDocument;
  const eventsDoc = JSON.parse(
    readRepoUtf8("docs/architecture/contracts/oak-events.v1.json"),
  ) as EventsContractDocument;
  const operations = collectOperations(apiDoc);

  const checks: ContractCheckResult[] = [
    runCheck("contract_freeze_hashes", "CONTRACT_FREEZE_V1", () => {
      assert.ok(freezeDoc.includes("SEC-CTRL-12"), "CONTRACT_FREEZE_V1 missing SEC-CTRL-12.");
      const frozenTargets = [
        "docs/architecture/contracts/oak-api.v1.json",
        "docs/architecture/contracts/oak-events.v1.json",
        "docs/architecture/API_AND_EVENT_CONTRACTS.md",
      ];
      const freezeLines = freezeDoc.split(/\r?\n/);
      const shaRegex = /`([0-9a-f]{64})`/;
      for (const relPath of frozenTargets) {
        const line = freezeLines.find((entry) => entry.includes(`\`${relPath}\``));
        const match = line ? shaRegex.exec(line) : null;
        assert.ok(match?.[1], `Missing frozen SHA-256 entry for ${relPath}`);
        const actualHash = computeFileSha256(relPath);
        assert.equal(actualHash, match[1], `SHA-256 drift detected on frozen artifact ${relPath}`);
      }
      return "Verified frozen SHA-256 hashes for oak-api.v1.json, oak-events.v1.json and API_AND_EVENT_CONTRACTS.md.";
    }),
    runCheck("openapi_metadata_and_d0_exclusions", "CONTRACT_FREEZE_V1", () => {
      assert.equal(apiDoc.openapi, "3.1.0");
      assert.equal(apiDoc["x-oak-contract-version"], "1.0.0");
      assert.equal(apiDoc["x-oak-d0-status"], "APPROVED");
      assert.equal(apiDoc["x-oak-d1-09-lock"], "blocked_by_D1_09");
      assert.equal(apiDoc["x-oak-excluded-d0-capabilities"]?.length, 15);
      assert.equal(operations.length, 56);
      return "Verified OpenAPI 3.1.0 v1.0.0 metadata, blocked_by_D1_09 lock, 15 D0 exclusions and 56 operations.";
    }),
    runCheck("sec_ctrl_01_cancel_registration_refs", "SEC-CTRL-01", () => {
      const cancelOp = operations.find((item) => item.op.operationId === "cancelMyRegistration");
      assert.ok(cancelOp, "cancelMyRegistration operation missing.");
      assert.equal(cancelOp.op.responses?.["400"]?.$ref, "#/components/responses/BadRequest");
      assert.equal(
        cancelOp.op.responses?.["422"]?.$ref,
        "#/components/responses/UnprocessableEntity",
      );
      assert.equal(cancelOp.op.responses?.["429"]?.$ref, "#/components/responses/TooManyRequests");
      return "cancelMyRegistration declares $ref responses for 400, 422 and 429.";
    }),
    runCheck("sec_ctrl_02_03_rate_limit_parity", "SEC-CTRL-02/SEC-CTRL-03", () => {
      const policyCounts = new Map<string, number>();
      for (const item of operations) {
        const policy = item.op["x-oak-slo"]?.rateLimitPolicy;
        assert.ok(
          policy && policy.trim().length > 0,
          `Missing rateLimitPolicy on ${item.method} ${item.path}`,
        );
        assert.equal(
          item.op.responses?.["429"]?.$ref,
          "#/components/responses/TooManyRequests",
          `Missing 429 $ref TooManyRequests on ${item.method} ${item.path}`,
        );
        policyCounts.set(policy, (policyCounts.get(policy) ?? 0) + 1);
      }
      assert.equal(
        policyCounts.size,
        23,
        `Expected 23 unique rateLimitPolicy tags, found ${String(policyCounts.size)}.`,
      );
      for (const policy of policyCounts.keys()) {
        assert.ok(
          apiContractDoc.includes(`\`${policy}\``),
          `Policy ${policy} missing in API_AND_EVENT_CONTRACTS.md §3.3.`,
        );
      }
      return "56/56 operations declare 429 $ref TooManyRequests and all 23 rateLimitPolicy tags match API_AND_EVENT_CONTRACTS.md §3.3.";
    }),
    runCheck("sec_ctrl_07_08_events_and_audit_keys", "SEC-CTRL-07/SEC-CTRL-08", () => {
      assert.equal(eventsDoc["x-oak-contract-version"], "1.0.0");
      assert.deepEqual(eventsDoc.$defs?.PaymentStatus?.enum, [
        "CREATED",
        "REQUIRES_ACTION",
        "SUCCEEDED",
        "FAILED",
        "REFUNDED",
      ]);
      const contractAuditKeys = (
        eventsDoc.$defs?.AuditLogEntry?.properties?.metadataSafe?.not?.anyOf ?? []
      ).map((entry) => entry.required?.[0] ?? "");
      assert.equal(contractAuditKeys.length, 23);
      assert.deepEqual(
        [...contractAuditKeys].sort(),
        [...FORBIDDEN_AUDIT_METADATA_KEYS].sort(),
        "AuditLogEntry forbidden metadata keys drifted from runtime scrubber.",
      );
      const evtCom02 = (eventsDoc["x-oak-event-catalog"] ?? []).find(
        (item) => item.eventId === "EVT-COM-02",
      );
      assert.deepEqual(evtCom02?.actorRole, ["ORG_OWNER", "ORG_MANAGER"]);
      return "oak-events.v1.json PaymentStatus closed enum, 23 AuditLog forbidden keys and EVT-COM-02 actorRole match runtime 1:1.";
    }),
    runCheck("sec_ctrl_09_admin_segregation_matrix", "SEC-CTRL-09", () => {
      let deniedCount = 0;
      const allowedOps: string[] = [];
      for (const item of operations) {
        const rbac = item.op["x-oak-rbac"];
        assert.ok(rbac, `Missing x-oak-rbac on ${item.method} ${item.path}`);
        const opId = item.op.operationId ?? `${item.method}:${item.path}`;
        const allowed = rbac.allowedRoles ?? [];
        const denied = rbac.deniedRoles ?? [];
        if (denied.includes("ADMIN")) {
          deniedCount += 1;
          assert.equal(
            allowed.includes("ADMIN"),
            false,
            `Operation ${opId} lists ADMIN in both allowedRoles and deniedRoles.`,
          );
        } else if (allowed.includes("ADMIN")) {
          allowedOps.push(opId);
          assert.ok(
            EXPECTED_ADMIN_ALLOWED_OPS.has(opId),
            `Unexpected ADMIN-allowed operation: ${opId}`,
          );
        } else {
          assert.fail(`Operation ${opId} omits ADMIN from both allowedRoles and deniedRoles.`);
        }
      }
      assert.equal(deniedCount, 48);
      assert.equal(allowedOps.length, EXPECTED_ADMIN_ALLOWED_OPS.size);
      return "48/56 operations deny ADMIN and only the 8 sanctioned operations allow ADMIN.";
    }),
    runCheck("sec_ctrl_10_return_to_contract_parity", "SEC-CTRL-10", () => {
      const schemaMeta =
        apiDoc.components?.schemas?.SafeInternalReturnTo?.["x-oak-runtime-validation"];
      assert.ok(schemaMeta, "Missing SafeInternalReturnTo x-oak-runtime-validation.");
      assert.equal(schemaMeta.ruleId, "SEC-CTRL-10");
      assert.equal(schemaMeta.preNormalizeLowercaseInspectionCopies, true);
      assert.equal(schemaMeta.singleDecodeOnly, true);
      assert.equal(schemaMeta.rejectDoubleEncoding, true);
      assert.equal(schemaMeta.preserveExactRootSlash, true);
      assert.equal(schemaMeta.fallbackDefault, "/mis-retos");

      const validPaths = [
        "/",
        "/explorar?disciplina=trail&municipio=buitrago-del-lozoya&nivel=MEDIO",
        "/explorar?intent=fav&eventId=40000000-0000-4000-8000-000000000001",
        "/mis-retos",
      ];
      for (const candidate of validPaths) {
        const res = validateSafeInternalReturnTo(candidate);
        assert.equal(res.valid, true, `Expected valid returnTo: ${candidate}`);
      }

      const invalidPaths = [
        "//evil.invalid",
        "/\\evil.invalid",
        "%2F%2Fevil.invalid",
        "%252f%252fevil.invalid",
        "HTTPS://evil.invalid",
        "JaVaScRiPt:alert(1)",
        "/explorar?EMAIL=a@b.invalid",
        "/entrar",
        "/registro",
        "/api/health",
        "/explorar\r\nSet-Cookie: x=1",
      ];
      for (const candidate of invalidPaths) {
        const res = validateSafeInternalReturnTo(candidate);
        assert.equal(res.valid, false, `Expected rejected returnTo: ${candidate}`);
      }
      return "SafeInternalReturnTo metadata and runtime validator match across 4 valid and 11 malicious payloads.";
    }),
    runCheck("zod_auth_org_http_error_contracts", "P2-004/P2-005/P2-008", () => {
      const sampleFormEntry = ["aaaa", "bbbb", "cccc", "dddd"].join("-");
      const sampleShortEntry = ["ab", "cde"].join("");
      assert.ok(
        RegisterAthleteRequestSchema.safeParse({
          email: "atleta@test.oak.invalid",
          password: sampleFormEntry,
          acceptPrivacyPolicy: true,
          privacyConsentVersion: "v1.0-synthetic",
          returnTo: "/explorar?nivel=MEDIO",
        }).success,
      );
      assert.equal(
        RegisterAthleteRequestSchema.safeParse({
          email: "atleta@test.oak.invalid",
          password: sampleFormEntry,
          acceptPrivacyPolicy: true,
          privacyConsentVersion: "v1.0-synthetic",
          nombre: "ExtraForbiddenField",
        }).success,
        false,
      );
      assert.equal(
        RegisterAthleteRequestSchema.safeParse({
          email: "atleta@test.oak.invalid",
          password: sampleShortEntry,
          acceptPrivacyPolicy: true,
          privacyConsentVersion: "v1.0-synthetic",
        }).success,
        false,
      );
      assert.ok(
        LoginPasswordRequestSchema.safeParse({
          email: "atleta@test.oak.invalid",
          password: sampleFormEntry,
          pendingIntent: {
            type: "FAVOURITE_SAVE",
            eventId: "40000000-0000-4000-8000-000000000001",
          },
        }).success,
      );
      assert.equal(
        LoginPasswordRequestSchema.safeParse({
          email: "atleta@test.oak.invalid",
          password: "x",
          returnTo: "https://evil.invalid",
        }).success,
        false,
      );
      assert.ok(PasswordRecoveryRequestSchema.safeParse({ email: "a@oak.invalid" }).success);
      assert.equal(
        NeutralAuthNoticeResponseSchema.safeParse({
          status: "ACCEPTED_NEUTRAL",
          messageEs: "Solicitud registrada.",
          access_token: "must-reject",
        }).success,
        false,
      );
      assert.ok(
        LoginSuccessResponseSchema.safeParse({
          authenticated: true,
          redirectTo: "/",
          favouriteIntentApplied: false,
        }).success,
      );
      assert.ok(LogoutResponseSchema.safeParse({ authenticated: false, redirectTo: "/" }).success);
      assert.ok(
        ActorSessionResponseSchema.safeParse({
          authenticated: false,
          userId: null,
          platformRole: null,
          mfaVerified: false,
          recentAuthValid: false,
          showProSwitcher: false,
          activeOrganizations: [],
        }).success,
      );

      assert.deepEqual(ORG_ROLES, ["ORG_OWNER", "ORG_MANAGER", "ORG_VIEWER"]);
      assert.deepEqual(MEMBERSHIP_STATUSES, ["INVITED", "ACTIVE", "REVOKED"]);
      assert.ok(AcceptInvitationRequestSchema.safeParse({ token: "a".repeat(32) }).success);
      assert.ok(
        AcceptInvitationResponseSchema.safeParse({
          membershipId: "10000000-0000-4000-8000-000000000001",
          organizationId: "20000000-0000-4000-8000-000000000001",
          orgRole: "ORG_MANAGER",
          status: "ACTIVE",
          acceptedAtUtc: "2026-12-20T10:00:00Z",
          redirectTo: "/pro",
        }).success,
      );
      assert.ok(
        InviteMemberRequestSchema.safeParse({
          invitedEmail: "organizador@oak.invalid",
          orgRole: "ORG_VIEWER",
        }).success,
      );
      assert.equal(ProPaginationQuerySchema.safeParse({ pageSize: 51 }).success, false);
      assert.equal(ProPaginationQuerySchema.safeParse({ pageSize: 5000 }).success, false);

      const corrId = "a0000000-0000-4000-8000-000000000901";
      const mapped = toOakErrorEnvelope(
        new OakHttpError({
          code: OAK_ERROR_CODES.VALIDATION_ERROR,
          httpStatus: 422,
          messageKey: "oak.errors.validation.failed",
          userMessageEs: "Revisa los campos marcados.",
          fieldErrors: [
            {
              field: "email",
              code: "INVALID_EMAIL",
              messageKey: "oak.errors.fields.invalidEmail",
              userMessageEs: "Introduce un correo válido.",
            },
          ],
        }),
        corrId,
      );
      assert.equal(mapped.httpStatus, 422);
      assert.ok(OakErrorEnvelopeSchema.safeParse(mapped.envelope).success);
      assert.equal(
        OakErrorEnvelopeSchema.safeParse({ ...mapped.envelope, stack: "leak" }).success,
        false,
      );
      return "All strict Zod schemas (auth, organization, pagination <= 50, OakErrorEnvelope) enforced negative rejections cleanly.";
    }),
    runCheck("zod_catalog_openapi_parity", "P3-001-P3-03/P3-002", () => {
      const searchOp = operations.find((item) => item.op.operationId === "searchPublicEvents");
      assert.ok(searchOp, "searchPublicEvents operation missing in oak-api.v1.json.");

      const paramComponents = new Map<string, OpenApiParameter>(
        Object.entries(apiDoc.components?.parameters ?? {}),
      );
      const resolvedQueryParams = new Map<string, OpenApiParameter>();
      for (const paramRef of searchOp.op.parameters ?? []) {
        const refPrefix = "#/components/parameters/";
        const refName = paramRef.$ref?.startsWith(refPrefix)
          ? paramRef.$ref.slice(refPrefix.length)
          : null;
        const resolved = refName ? paramComponents.get(refName) : paramRef;
        if (resolved?.in === "query" && resolved.name) {
          resolvedQueryParams.set(resolved.name, resolved);
        }
      }

      assert.deepEqual(
        [...resolvedQueryParams.keys()].sort(),
        [...CATALOG_ALLOWED_QUERY_PARAMS].sort(),
        "Catalog query parameter set drifted from oak-api.v1.json searchPublicEvents.",
      );
      assert.equal(resolvedQueryParams.get("q")?.schema?.maxLength, CATALOG_QUERY_MAX_LENGTH);
      assert.deepEqual(
        resolvedQueryParams.get("distancia")?.schema?.enum,
        CATALOG_DISTANCE_BUCKETS,
      );
      assert.equal(resolvedQueryParams.get("distMinKm")?.schema?.minimum, CATALOG_MIN_DISTANCE_KM);
      assert.equal(resolvedQueryParams.get("distMinKm")?.schema?.maximum, CATALOG_MAX_DISTANCE_KM);
      assert.equal(resolvedQueryParams.get("distMaxKm")?.schema?.minimum, CATALOG_MIN_DISTANCE_KM);
      assert.equal(resolvedQueryParams.get("distMaxKm")?.schema?.maximum, CATALOG_MAX_DISTANCE_KM);
      assert.deepEqual(resolvedQueryParams.get("orden")?.schema?.enum, CATALOG_SORT_ORDERS);
      assert.equal(resolvedQueryParams.get("orden")?.schema?.default, DEFAULT_CATALOG_SORT_ORDER);
      assert.equal(resolvedQueryParams.get("pagina")?.schema?.minimum, 1);
      assert.equal(resolvedQueryParams.get("pagina")?.schema?.default, DEFAULT_CATALOG_PAGE);
      assert.equal(resolvedQueryParams.get("pageSize")?.schema?.minimum, 1);
      assert.equal(resolvedQueryParams.get("pageSize")?.schema?.maximum, MAX_CATALOG_PAGE_SIZE);
      assert.equal(resolvedQueryParams.get("pageSize")?.schema?.default, DEFAULT_CATALOG_PAGE_SIZE);

      assert.deepEqual(apiDoc.components?.schemas?.Discipline?.enum, DISCIPLINES);
      assert.deepEqual(apiDoc.components?.schemas?.EventLevel?.enum, EVENT_LEVELS);
      assert.deepEqual(apiDoc.components?.schemas?.EventStatus?.enum, EVENT_STATUSES);
      assert.equal(apiDoc.components?.schemas?.MadridMunicipality?.["x-oak-allowlist-count"], 55);
      assert.deepEqual(
        apiDoc.components?.schemas?.MadridMunicipality?.["x-oak-allowlist-normalized"],
        MADRID_MUNICIPALITIES_NORMALIZED,
      );

      const responseSchemaDoc = apiDoc.components?.schemas?.PublicCatalogSearchResponse;
      assert.ok(responseSchemaDoc?.example, "Missing PublicCatalogSearchResponse OpenAPI example.");
      const parsedExample = PublicCatalogSearchResponseSchema.safeParse(responseSchemaDoc.example);
      assert.equal(
        parsedExample.success,
        true,
        "PublicCatalogSearchResponse OpenAPI example failed Zod strict validation.",
      );
      const openApiAppliedKeys = Object.keys(
        responseSchemaDoc.properties?.appliedFilters?.properties ?? {},
      ).sort();
      assert.deepEqual(openApiAppliedKeys, [
        "disciplina",
        "distMaxKm",
        "distMinKm",
        "distancia",
        "fechaDesde",
        "fechaHasta",
        "municipio",
        "nivel",
        "orden",
        "q",
      ]);

      const validFullQuery = PublicCatalogSearchQuerySchema.safeParse({
        q: "  Puentes   Viejas ",
        disciplina: "trail",
        municipio: "Buitrago del Lozoya",
        fechaDesde: "2027-04-01",
        fechaHasta: "2027-04-30",
        distancia: "10k-25k",
        distMinKm: "10",
        distMaxKm: "25",
        nivel: "MEDIO",
        orden: "precio_asc",
        pagina: "2",
        pageSize: "24",
      });
      assert.equal(validFullQuery.success, true);
      if (validFullQuery.success) {
        assert.equal(validFullQuery.data.municipio, "buitrago del lozoya");
        assert.equal(validFullQuery.data.q, "Puentes Viejas");
      }

      assert.equal(
        PublicCatalogSearchQuerySchema.safeParse({ disciplina: "ciclismo" }).success,
        false,
      );
      assert.equal(
        PublicCatalogSearchQuerySchema.safeParse({ municipio: "Segovia" }).success,
        false,
      );
      assert.equal(
        PublicCatalogSearchQuerySchema.safeParse({
          fechaDesde: "2027-06-01",
          fechaHasta: "2027-05-01",
        }).success,
        false,
      );
      assert.equal(
        PublicCatalogSearchQuerySchema.safeParse({ distMinKm: "30", distMaxKm: "10" }).success,
        false,
      );
      assert.equal(PublicCatalogSearchQuerySchema.safeParse({ distMaxKm: "501" }).success, false);
      assert.equal(PublicCatalogSearchQuerySchema.safeParse({ q: "a".repeat(81) }).success, false);
      assert.equal(PublicCatalogSearchQuerySchema.safeParse({ pageSize: "25" }).success, false);
      assert.equal(PublicCatalogSearchQuerySchema.safeParse({ extra: "1" }).success, false);
      assert.equal(PublicCatalogPaginationQuerySchema.safeParse({ pageSize: "25" }).success, false);
      assert.equal(
        PublicEventSummarySchema.safeParse({
          ...((responseSchemaDoc.example as { items: Record<string, unknown>[] }).items[0] ?? {}),
          internalNotes: "forbidden",
        }).success,
        false,
      );

      const detailOp = operations.find(
        (item) => item.op.operationId === "getPublicEventDetailBySlug",
      );
      assert.ok(detailOp, "getPublicEventDetailBySlug operation missing in oak-api.v1.json.");
      assert.deepEqual(Object.keys(detailOp.op.responses ?? {}).sort(), ["200", "404", "429"]);
      assert.equal(detailOp.op["x-oak-slo"]?.rateLimitPolicy, "public-catalog-60rpm");

      const slugParamDoc = paramComponents.get("EventSlugPathParam");
      assert.ok(slugParamDoc, "EventSlugPathParam missing in oak-api.v1.json.");
      assert.equal(EventSlugPathParamSchema.safeParse("trail-puentes-viejas-lozoya").success, true);
      assert.equal(EventSlugPathParamSchema.safeParse("Trail_Invalid").success, false);
      assert.equal(EventSlugPathParamSchema.safeParse("ab").success, false);
      assert.equal(EventSlugPathParamSchema.safeParse("bad--slug").success, false);

      const detailSchemaDoc = apiDoc.components?.schemas?.PublicEventDetail;
      assert.ok(detailSchemaDoc?.example, "Missing PublicEventDetail OpenAPI example.");
      assert.deepEqual(detailSchemaDoc.properties?.status?.enum, PUBLIC_EVENT_DETAIL_STATUSES);
      assert.deepEqual(detailSchemaDoc.properties?.registrationBlockedReason?.enum, [
        null,
        ...REGISTRATION_BLOCKED_REASONS,
      ]);
      assert.deepEqual(
        [...(detailSchemaDoc.required ?? [])].sort(),
        Object.keys(PublicEventDetailSchema.shape).sort(),
      );
      assert.deepEqual(
        [...(apiDoc.components?.schemas?.PublicOrganizationDto?.required ?? [])].sort(),
        Object.keys(PublicOrganizationDtoSchema.shape).sort(),
      );
      assert.deepEqual(
        [...(apiDoc.components?.schemas?.PublicModalityDto?.required ?? [])].sort(),
        Object.keys(PublicModalityDtoSchema.shape).sort(),
      );
      assert.deepEqual(
        [...(apiDoc.components?.schemas?.PublicPriceTierDto?.required ?? [])].sort(),
        Object.keys(PublicPriceTierDtoSchema.shape).sort(),
      );
      assert.deepEqual(
        [...(apiDoc.components?.schemas?.EventMediaDto?.required ?? [])].sort(),
        Object.keys(EventMediaDtoSchema.shape).sort(),
      );

      const parsedDetailExample = PublicEventDetailSchema.safeParse(detailSchemaDoc.example);
      assert.equal(
        parsedDetailExample.success,
        true,
        "PublicEventDetail OpenAPI example failed Zod strict validation.",
      );
      for (const forbiddenKey of [
        "internalNotes",
        "privateOpsContactEmail",
        "privateOpsPhone",
        "commercialNotes",
      ]) {
        assert.equal(
          PublicEventDetailSchema.safeParse({
            ...(detailSchemaDoc.example as Record<string, unknown>),
            [forbiddenKey]: "forbidden",
          }).success,
          false,
          `PublicEventDetailSchema must reject ${forbiddenKey}`,
        );
      }

      const listFavOp = operations.find((item) => item.op.operationId === "listMyFavourites");
      const addFavOp = operations.find((item) => item.op.operationId === "addFavourite");
      const removeFavOp = operations.find((item) => item.op.operationId === "removeFavourite");
      assert.ok(listFavOp, "listMyFavourites operation missing in oak-api.v1.json.");
      assert.ok(addFavOp, "addFavourite operation missing in oak-api.v1.json.");
      assert.ok(removeFavOp, "removeFavourite operation missing in oak-api.v1.json.");
      assert.deepEqual(Object.keys(listFavOp.op.responses ?? {}).sort(), [
        "200",
        "401",
        "403",
        "422",
        "429",
      ]);
      assert.deepEqual(Object.keys(addFavOp.op.responses ?? {}).sort(), [
        "200",
        "401",
        "403",
        "404",
        "429",
      ]);
      assert.deepEqual(Object.keys(removeFavOp.op.responses ?? {}).sort(), [
        "200",
        "401",
        "403",
        "429",
      ]);
      assert.equal(listFavOp.op["x-oak-slo"]?.rateLimitPolicy, "athlete-read-60rpm");
      assert.equal(addFavOp.op["x-oak-slo"]?.rateLimitPolicy, "athlete-write-30rpm");
      assert.equal(removeFavOp.op["x-oak-slo"]?.rateLimitPolicy, "athlete-write-30rpm");
      for (const favOp of [listFavOp, addFavOp, removeFavOp]) {
        assert.deepEqual(favOp.op["x-oak-rbac"]?.allowedRoles, [
          "ATHLETE",
          "ORG_OWNER",
          "ORG_MANAGER",
          "ORG_VIEWER",
        ]);
        assert.deepEqual(favOp.op["x-oak-rbac"]?.deniedRoles, ["ANONYMOUS", "ADMIN"]);
      }

      const favQueryParams: string[] = [];
      for (const paramRef of listFavOp.op.parameters ?? []) {
        const refPrefix = "#/components/parameters/";
        const refName = paramRef.$ref?.startsWith(refPrefix)
          ? paramRef.$ref.slice(refPrefix.length)
          : null;
        const resolved = refName ? paramComponents.get(refName) : paramRef;
        if (resolved?.in === "query" && resolved.name) {
          favQueryParams.push(resolved.name);
        }
      }
      assert.deepEqual(
        favQueryParams.sort(),
        [...CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS].sort(),
        "listMyFavourites query parameters drifted from oak-api.v1.json.",
      );

      const favListSchemaDoc = apiDoc.components?.schemas?.FavouriteListResponse;
      assert.ok(favListSchemaDoc, "FavouriteListResponse schema missing in oak-api.v1.json.");
      assert.deepEqual(
        [...(favListSchemaDoc.required ?? [])].sort(),
        Object.keys(FavouriteListResponseSchema.shape).sort(),
      );
      assert.equal(favListSchemaDoc.properties?.items?.maxItems, MAX_CATALOG_PAGE_SIZE);
      assert.equal(favListSchemaDoc.properties?.pagina?.minimum, 1);
      assert.equal(favListSchemaDoc.properties?.pageSize?.minimum, 1);
      assert.equal(favListSchemaDoc.properties?.pageSize?.maximum, MAX_CATALOG_PAGE_SIZE);

      const favToggleSchemaDoc = apiDoc.components?.schemas?.FavouriteToggleResponse;
      assert.ok(favToggleSchemaDoc, "FavouriteToggleResponse schema missing in oak-api.v1.json.");
      assert.deepEqual(
        [...(favToggleSchemaDoc.required ?? [])].sort(),
        Object.keys(FavouriteToggleResponseSchema.shape).sort(),
      );

      const exampleSummary = (responseSchemaDoc.example as { items: Record<string, unknown>[] })
        .items[0];
      assert.ok(exampleSummary, "Missing PublicEventSummary item in search response example.");
      assert.equal(
        FavouriteListResponseSchema.safeParse({
          items: [{ ...exampleSummary, isFavourite: true }],
          pagina: 1,
          pageSize: 12,
          totalItems: 1,
          totalPages: 1,
        }).success,
        true,
      );
      assert.equal(
        FavouriteListResponseSchema.safeParse({
          items: [],
          pagina: 1,
          pageSize: 25,
          totalItems: 0,
          totalPages: 0,
        }).success,
        false,
      );
      assert.equal(
        FavouriteToggleResponseSchema.safeParse({
          eventId: "40000000-0000-4000-8000-000000000001",
          isFavourite: true,
        }).success,
        true,
      );
      assert.equal(
        FavouriteToggleResponseSchema.safeParse({
          eventId: "not-a-uuid",
          isFavourite: true,
        }).success,
        false,
      );
      assert.equal(
        FavouriteToggleResponseSchema.safeParse({
          eventId: "40000000-0000-4000-8000-000000000001",
          isFavourite: true,
          userId: "20000000-0000-4000-8000-000000000001",
        }).success,
        false,
      );
      assert.equal(FavouriteListQuerySchema.safeParse({ user_id: "spoof" }).success, false);
      assert.equal(FavouriteListQuerySchema.safeParse({ pageSize: "25" }).success, false);
      assert.equal(
        FavouriteEventIdPathParamSchema.safeParse("40000000-0000-4000-8000-000000000001").success,
        true,
      );
      assert.equal(FavouriteEventIdPathParamSchema.safeParse("invalid-id").success, false);

      return "Catalog Zod contracts, 12 searchPublicEvents params, PublicEventDetail, FavouriteListResponse/FavouriteToggleResponse (UC-CAT-03..05), 55 Madrid municipalities, enums, bounds and OpenAPI examples match oak-api.v1.json 1:1.";
    }),
    runCheck("synthetic_dataset_contract", "P0-009", () => {
      const validated = validateSyntheticDataset(seedData);
      assert.equal(validated.organizations.length, 2);
      assert.equal(validated.events.length, 12);
      assert.equal(validated.defaultTimezone, "Europe/Madrid");
      assert.equal(validated.defaultCurrency, "EUR");
      return "oak-seed.v1.json passed schema, invariants, .invalid emails, integer EUR cents, UTC/Europe/Madrid and banned mock checks.";
    }),
    runCheck("sec_ctrl_12_env_fail_closed", "SEC-CTRL-12", () => {
      const validTestEnv = {
        APP_ENV: "test",
        DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
      };
      assert.equal(parseEnv(validTestEnv).APP_ENV, "test");
      const fakeLiveKey = ["sk", "live", "forbidden_contract_check"].join("_");
      assert.throws(() => parseEnv({ ...validTestEnv, STRIPE_SECRET_KEY: fakeLiveKey }));
      assert.throws(() => parseEnv({ ...validTestEnv, OAK_ENABLE_LIVE_PAYMENTS: "true" }));
      assert.throws(() =>
        parseEnv({
          APP_ENV: "production",
          NEXT_PUBLIC_APP_URL: "https://oak.invalid",
          DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_prod",
          NEXT_PUBLIC_SUPABASE_URL: "https://auth.oak.invalid",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon",
          SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
          STRIPE_SECRET_KEY: "synthetic-stripe",
          NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "synthetic-pub",
          STRIPE_WEBHOOK_SECRET: "synthetic-wh",
          RESEND_API_KEY: "synthetic-resend",
          SENTRY_DSN: "https://sentry.oak.invalid/1",
          OAK_EMAIL_FROM: "avisos@oak.invalid",
          OAK_ALLOW_DEMO_SEED: "true",
        }),
      );
      const nonReservedEmail = ["avisos", ["oak-real", "org"].join(".")].join("@");
      assert.throws(() =>
        parseEnv({
          ...validTestEnv,
          OAK_EMAIL_FROM: nonReservedEmail,
        }),
      );
      return "src/shared/env.ts rejects live Stripe keys, live payments flag outside production, demo seed in production and non-reserved pre-prod emails.";
    }),
  ];

  const passed = checks.filter((c) => c.status === "PASS").length;
  const failed = checks.length - passed;
  return {
    token: "CONTRACT_TEST",
    gate: "G3",
    taskId: "P2-010",
    status: failed === 0 ? "PASS" : "FAIL",
    timestampUtc: new Date().toISOString(),
    summary: { passed, failed, total: checks.length },
    checks,
  };
}

function main(): void {
  const reportArg = parseReportArg(process.argv.slice(2));
  const resolvedReport = resolveInsideReports(reportArg);
  const report = evaluateContractChecks();

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.mkdirSync(path.dirname(resolvedReport), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  for (const check of report.checks) {
    const stream = check.status === "PASS" ? process.stdout : process.stderr;
    stream.write(`[CONTRACT:${check.status}] ${check.id} (${check.control}): ${check.details}\n`);
  }

  if (report.status !== "PASS") {
    process.stderr.write(
      `[CONTRACT] FAIL (${String(report.summary.passed)}/${String(report.summary.total)}) -> ${reportArg}\n`,
    );
    process.exit(1);
  }

  process.stdout.write(
    `[CONTRACT] PASS (${String(report.summary.passed)}/${String(report.summary.total)}) -> ${reportArg}\n`,
  );
}

const isDirectEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectEntry) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[CONTRACT] ERROR ${message}\n`);
    process.exit(1);
  }
}
