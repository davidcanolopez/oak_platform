import { beforeEach, describe, expect, it, vi } from "vitest";
import { PiiViolationError } from "@/modules/audit-observability";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  resetAuthRateLimiterForTests,
  type AuthenticatedActorContext,
  type OrgRole,
} from "@/modules/identity";
import type { OrganizationRepository } from "@/modules/organization";
import {
  ANONYMIZED_FULL_NAME,
  assertOrganizerEventsReadRateLimit,
  assertOrganizerEventsWriteRateLimit,
  assertOrganizerParticipantsCsvExportRateLimit,
  buildCsvContentDisposition,
  buildParticipantsCsvExportAuditMetadata,
  createPgParticipantsCsvRepository,
  createParticipantsCsvReadableStream,
  CSV_CRLF,
  CSV_EXPORT_FORMAT,
  CSV_EXPORT_HEADERS,
  CSV_EXPORT_STREAM_BATCH_SIZE,
  CsvExportEventIdParamSchema,
  csvExportLimitExceededError,
  escapeRfc4180Field,
  executeExportEventParticipantsCsvRoute,
  exportParticipantsCsv,
  formatCsvCell,
  formatCsvHeaderRow,
  formatCsvRow,
  formatNonNegativeCentsForCsv,
  formatUtcOffsetMinutes,
  formatUtcToMadridIso,
  insertParticipantsExportAuditLog,
  MAX_CSV_EXPORT_ROWS,
  neutralizeCsvFormulaCell,
  ORGANIZER_EVENTS_RATE_LIMIT_POLICIES,
  OrganizerOpsDomainError,
  ParticipantsCsvExportQuerySchema,
  projectParticipantCsvRow,
  sanitizeCsvExportSlug,
  type OrganizerEventsRepository,
  type ParticipantCsvDbInput,
  type ParticipantsCsvRepository,
} from "@/modules/organizer-ops";
import { GET as exportCsvRouteGet } from "@/app/api/v1/pro/events/[eventId]/participants/export.csv/route";
import type { DbExecutor, DbTransaction } from "@/shared/infrastructure/db";

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  owner: "20000000-0000-4000-8000-000000000003",
  manager: "20000000-0000-4000-8000-000000000501",
  viewer: "20000000-0000-4000-8000-000000000502",
  admin: "20000000-0000-4000-8000-000000000008",
  event1: "40000000-0000-4000-8000-000000000001",
  mod1: "50000000-0000-4000-8000-000000000001",
  reg1: "70000000-0000-4000-8000-000000000001",
  audit1: "a0000000-0000-4000-8000-000000000001",
  corr1: "d5080000-0000-4000-8000-000000000001",
} as const;

const NOW = new Date("2026-12-30T10:00:00.000Z");

function sampleRow(overrides: Partial<ParticipantCsvDbInput> = {}): ParticipantCsvDbInput {
  return {
    registrationId: IDS.reg1,
    registrationCode: "OAK-TEST-001",
    status: "CONFIRMED",
    modalityName: "Trail 21K",
    totalCents: 4500,
    currency: "EUR",
    confirmedAtUtc: "2026-07-15T10:30:00.000Z",
    fullName: "Corredor Sintetico",
    email: "corredor@oak-demo.invalid",
    phone: "+34600000000",
    emergencyContact: "Contacto +34600000001",
    clubOrTeam: "Club Sierra Demo",
    anonymizedAtUtc: null,
    ...overrides,
  };
}

function makeActor(
  userId: string,
  orgRole?: OrgRole,
  organizationId: string = IDS.org1,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: orgRole
      ? [
          {
            organizationId,
            slug: "club-demo",
            displayName: "Club Demo",
            orgRole,
          },
        ]
      : [],
    nowUtc: NOW,
  });
}

function makeOrgRepo(role: OrgRole | null = "ORG_OWNER"): OrganizationRepository {
  return {
    getActorMembershipForOrganization: vi.fn(async (userId, organizationId) =>
      role
        ? {
            organizationId,
            orgRole: role,
            status: "ACTIVE" as const,
            slug: "club-demo",
            displayName: "Club Demo",
          }
        : null,
    ),
  } as unknown as OrganizationRepository;
}

function makeEventsRepo(
  result:
    | { readonly kind: "no_active_org" }
    | { readonly kind: "not_found" }
    | {
        readonly kind: "found";
        readonly event: {
          readonly id: string;
          readonly organizationId: string;
          readonly status: "PUBLISHED" | "DRAFT";
        };
      } = {
    kind: "found",
    event: { id: IDS.event1, organizationId: IDS.org1, status: "PUBLISHED" },
  },
): Pick<OrganizerEventsRepository, "findEventOwnershipHeader"> {
  return {
    findEventOwnershipHeader: vi.fn(async () => result),
  };
}

async function readStreamChunks(stream: ReadableStream<Uint8Array>): Promise<{
  readonly chunks: readonly string[];
  readonly bytes: Uint8Array;
  readonly text: string;
}> {
  const reader = stream.getReader();
  const rawChunks: Uint8Array[] = [];
  const textChunks: string[] = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    rawChunks.push(value);
    textChunks.push(decoder.decode(value, { stream: true }));
  }
  const totalLen = rawChunks.reduce((sum, part) => sum + part.byteLength, 0);
  const bytes = new Uint8Array(totalLen);
  let offset = 0;
  for (const part of rawChunks) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return { chunks: textChunks, bytes, text: textChunks.join("") };
}

function makeFakeDbExecutor(options: {
  readonly eventSlug?: string | null;
  readonly dbRows?: readonly Record<string, unknown>[];
  readonly auditReturningId?: string | null;
  readonly failAudit?: Error;
}): {
  readonly executor: DbExecutor;
  readonly queries: { readonly sql: string; readonly params: readonly unknown[] }[];
} {
  const queries: { readonly sql: string; readonly params: readonly unknown[] }[] = [];

  const tx: DbTransaction = {
    async query<T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
      queries.push({ sql, params });
      if (sql.includes("SELECT e.slug")) {
        return {
          rows:
            options.eventSlug === null
              ? []
              : ([{ slug: options.eventSlug ?? "trail-guadarrama-2027" }] as unknown as T[]),
          rowCount: options.eventSlug === null ? 0 : 1,
        };
      }
      if (sql.includes("FROM public.registrations r")) {
        const rows = options.dbRows ?? [];
        return { rows: rows as unknown as T[], rowCount: rows.length };
      }
      if (sql.includes("INSERT INTO public.audit_logs")) {
        if (options.failAudit) {
          throw options.failAudit;
        }
        return {
          rows:
            options.auditReturningId === null
              ? []
              : ([{ id: options.auditReturningId ?? IDS.audit1 }] as unknown as T[]),
          rowCount: options.auditReturningId === null ? 0 : 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const executor: DbExecutor = {
    driver: "pglite",
    async query() {
      return { rows: [], rowCount: 0 };
    },
    async transaction<T>(fn: (transaction: DbTransaction) => Promise<T>): Promise<T> {
      return fn(tx);
    },
    async close() {},
  };

  return { executor, queries };
}

function makeRawDbRow(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    registration_id: IDS.reg1,
    registration_code: "OAK-DB-001",
    modality_name: "Trail 21K",
    status: "CONFIRMED",
    full_name: "Lucia Demo",
    email: "lucia@oak-demo.invalid",
    club_or_team: "Club Madrid",
    phone: "+34611000000",
    emergency_contact: "Pedro +34611000001",
    total_cents: "2500",
    currency: "EUR",
    confirmed_at_utc: new Date("2026-01-15T10:00:00.000Z"),
    anonymized_at_utc: null,
    ...overrides,
  };
}

beforeEach(() => {
  resetAuthRateLimiterForTests();
  vi.restoreAllMocks();
});

describe("participants-csv domain (100% L/B)", () => {
  it("exposes exact 12 headers, constants, strict schemas and limit error", () => {
    expect(CSV_EXPORT_HEADERS).toEqual([
      "codigo_inscripcion",
      "modalidad",
      "estado",
      "nombre_completo",
      "email",
      "club_equipo",
      "telefono",
      "contacto_emergencia",
      "importe_centimos",
      "moneda",
      "fecha_confirmacion_madrid",
      "anonimizado_en_madrid",
    ]);
    expect(MAX_CSV_EXPORT_ROWS).toBe(10_000);
    expect(CSV_EXPORT_STREAM_BATCH_SIZE).toBe(500);
    expect(CSV_EXPORT_FORMAT).toBe("rfc4180_utf8");

    expect(CsvExportEventIdParamSchema.parse(IDS.event1.toUpperCase())).toBe(IDS.event1);
    expect(CsvExportEventIdParamSchema.safeParse("not-uuid").success).toBe(false);

    expect(ParticipantsCsvExportQuerySchema.parse({})).toEqual({});
    expect(
      ParticipantsCsvExportQuerySchema.parse({
        modalidadId: IDS.mod1.toUpperCase(),
        estado: "CONFIRMED",
      }),
    ).toEqual({ modalidadId: IDS.mod1, estado: "CONFIRMED" });
    expect(ParticipantsCsvExportQuerySchema.safeParse({ estado: "DRAFT" }).success).toBe(false);
    expect(ParticipantsCsvExportQuerySchema.safeParse({ estado: "UNKNOWN" }).success).toBe(false);
    expect(ParticipantsCsvExportQuerySchema.safeParse({ modalidadId: "bad" }).success).toBe(false);
    expect(ParticipantsCsvExportQuerySchema.safeParse({ extra: "1" }).success).toBe(false);

    const err = csvExportLimitExceededError();
    expect(err).toBeInstanceOf(OrganizerOpsDomainError);
    expect(err.code).toBe("CSV_EXPORT_LIMIT_EXCEEDED");
    expect(err.httpStatus).toBe(422);
    expect(err.userMessageEs).toContain("10.000");
  });

  it("neutralizes all NT-08 CSV formula injection prefixes and applies RFC 4180 escaping", () => {
    const injectedVectors: readonly [string, string][] = [
      ["=SUM(A1:A2)", "'=SUM(A1:A2)"],
      ["+34600000000", "'+34600000000"],
      ["-10", "'-10"],
      ["@foo", "'@foo"],
      ["\t=1", "'\t=1"],
      ["\r@foo", "'\r@foo"],
      ["\n-1", "'\n-1"],
      ["\tplain", "'\tplain"],
      ["\rplain", "'\rplain"],
      ["\nplain", "'\nplain"],
      ["  =1", "'  =1"],
      ["\u00A0+1", "'\u00A0+1"],
      ["\uFEFF=1", "'\uFEFF=1"],
      ["\u200B@cmd", "'\u200B@cmd"],
      ["\u200D-1", "'\u200D-1"],
    ];
    for (const [input, expected] of injectedVectors) {
      expect(neutralizeCsvFormulaCell(input)).toBe(expected);
    }

    expect(neutralizeCsvFormulaCell("Carlos Demo")).toBe("Carlos Demo");
    expect(neutralizeCsvFormulaCell("   ")).toBe("   ");
    expect(neutralizeCsvFormulaCell("")).toBe("");
    expect(neutralizeCsvFormulaCell("0")).toBe("0");

    expect(escapeRfc4180Field("simple")).toBe("simple");
    expect(escapeRfc4180Field("a,b")).toBe('"a,b"');
    expect(escapeRfc4180Field('a"b')).toBe('"a""b"');
    expect(escapeRfc4180Field("a\nb")).toBe('"a\nb"');
    expect(escapeRfc4180Field("a\rb")).toBe('"a\rb"');
    expect(escapeRfc4180Field("a\r\nb")).toBe('"a\r\nb"');

    expect(formatCsvCell('=HYPERLINK("https://evil.invalid","x")')).toBe(
      `"'=HYPERLINK(""https://evil.invalid"",""x"")"`,
    );
    expect(formatCsvCell("\r@foo")).toBe(`"'\r@foo"`);
    expect(formatCsvCell("\n-1")).toBe(`"'\n-1"`);
    expect(formatCsvCell("Peñalara Trail €")).toBe("Peñalara Trail €");
    expect(formatCsvHeaderRow()).toBe(`${CSV_EXPORT_HEADERS.join(",")}${CSV_CRLF}`);
    expect(formatCsvHeaderRow().startsWith("\uFEFF")).toBe(false);
    expect(formatCsvRow(["OAK-1", "Trail, 10K", "+34600000000"])).toBe(
      `OAK-1,"Trail, 10K",'+34600000000${CSV_CRLF}`,
    );
  });

  it("formats non-negative cents, UTC offsets and Europe/Madrid DST ISO-8601 timestamps", () => {
    expect(formatNonNegativeCentsForCsv(0)).toBe("0");
    expect(formatNonNegativeCentsForCsv(4500)).toBe("4500");
    expect(() => formatNonNegativeCentsForCsv(-1)).toThrow(RangeError);
    expect(() => formatNonNegativeCentsForCsv(12.5)).toThrow(RangeError);
    expect(() => formatNonNegativeCentsForCsv(Number.NaN)).toThrow(RangeError);

    expect(formatUtcOffsetMinutes(0)).toBe("+00:00");
    expect(formatUtcOffsetMinutes(60)).toBe("+01:00");
    expect(formatUtcOffsetMinutes(120)).toBe("+02:00");
    expect(formatUtcOffsetMinutes(-300)).toBe("-05:00");
    expect(formatUtcOffsetMinutes(-210)).toBe("-03:30");

    expect(formatUtcToMadridIso(null)).toBe("");
    expect(() => formatUtcToMadridIso("not-a-date")).toThrow(RangeError);
    expect(formatUtcToMadridIso("2026-01-15T10:30:00.000Z")).toBe("2026-01-15T11:30:00+01:00");
    expect(formatUtcToMadridIso("2026-01-15T23:30:00.000Z")).toBe("2026-01-16T00:30:00+01:00");
    expect(formatUtcToMadridIso("2026-07-15T10:30:00.000Z")).toBe("2026-07-15T12:30:00+02:00");
    // DST spring forward (2026-03-29 01:00Z)
    expect(formatUtcToMadridIso("2026-03-29T00:59:59.000Z")).toBe("2026-03-29T01:59:59+01:00");
    expect(formatUtcToMadridIso("2026-03-29T01:00:00.000Z")).toBe("2026-03-29T03:00:00+02:00");
    // DST fall back (2026-10-25 01:00Z)
    expect(formatUtcToMadridIso("2026-10-25T00:59:59.000Z")).toBe("2026-10-25T02:59:59+02:00");
    expect(formatUtcToMadridIso("2026-10-25T01:00:00.000Z")).toBe("2026-10-25T02:00:00+01:00");
  });

  it("sanitizes filenames against CRLF, quotes, path traversal and excessive length", () => {
    expect(sanitizeCsvExportSlug("Trail-Guadarrama-2027")).toBe("trail-guadarrama-2027");
    expect(sanitizeCsvExportSlug("Trail Guadarrama Otoño 2026")).toBe(
      "trail-guadarrama-otono-2026",
    );
    expect(sanitizeCsvExportSlug('../../etc/passwd"\r\nX-Injected: 1')).toBe(
      "etc-passwd-x-injected-1",
    );
    expect(sanitizeCsvExportSlug("---!!!---")).toBe("evento");
    expect(sanitizeCsvExportSlug("")).toBe("evento");
    const overlong = `${"a".repeat(63)}-bbbbbbbb`;
    const sanitizedLong = sanitizeCsvExportSlug(overlong);
    expect(sanitizedLong).toBe("a".repeat(63));
    expect(sanitizedLong.length).toBeLessThanOrEqual(64);
    expect(buildCsvContentDisposition("Trail Sierra")).toBe(
      'attachment; filename="participantes-trail-sierra.csv"',
    );
  });

  it("projects BR-01 anonymized rows defensively, handles nulls and streams in 500-row batches without BOM", async () => {
    expect(projectParticipantCsvRow(sampleRow())).toEqual([
      "OAK-TEST-001",
      "Trail 21K",
      "CONFIRMED",
      "Corredor Sintetico",
      "corredor@oak-demo.invalid",
      "Club Sierra Demo",
      "+34600000000",
      "Contacto +34600000001",
      "4500",
      "EUR",
      "2026-07-15T12:30:00+02:00",
      "",
    ]);

    expect(
      projectParticipantCsvRow(
        sampleRow({
          clubOrTeam: null,
          phone: null,
          emergencyContact: null,
          confirmedAtUtc: null,
        }),
      ),
    ).toEqual([
      "OAK-TEST-001",
      "Trail 21K",
      "CONFIRMED",
      "Corredor Sintetico",
      "corredor@oak-demo.invalid",
      "",
      "",
      "",
      "4500",
      "EUR",
      "",
      "",
    ]);

    // Defensive BR-01 masking even if stale DB fields existed
    expect(
      projectParticipantCsvRow(
        sampleRow({
          fullName: "Stale Name Must Not Leak",
          email: "stale@oak-demo.invalid",
          clubOrTeam: "Stale Club",
          phone: "+34699999999",
          emergencyContact: "Stale Emergency",
          anonymizedAtUtc: "2026-12-26T10:00:00.000Z",
        }),
      ),
    ).toEqual([
      "OAK-TEST-001",
      "Trail 21K",
      "CONFIRMED",
      ANONYMIZED_FULL_NAME,
      `deleted-${IDS.reg1}@anon.oak.invalid`,
      "",
      "",
      "",
      "4500",
      "EUR",
      "2026-07-15T12:30:00+02:00",
      "2026-12-26T11:00:00+01:00",
    ]);

    expect(
      buildParticipantsCsvExportAuditMetadata({
        rowCount: 3,
        hasModalityFilter: true,
        statusFilter: "CONFIRMED",
      }),
    ).toEqual({
      flow: "participants_csv_export",
      rowCount: 3,
      hasModalityFilter: true,
      statusFilter: "CONFIRMED",
      format: "rfc4180_utf8",
    });

    const empty = await readStreamChunks(createParticipantsCsvReadableStream([]));
    expect(empty.chunks).toHaveLength(1);
    expect(empty.bytes.slice(0, 3)).not.toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    expect(empty.text).toBe(formatCsvHeaderRow());

    const rows = Array.from({ length: 1_200 }, (_, i) =>
      sampleRow({ registrationCode: `OAK-${i}` }),
    );
    const streamed = await readStreamChunks(createParticipantsCsvReadableStream(rows));
    expect(streamed.chunks).toHaveLength(4); // header + 500 + 500 + 200
    expect(streamed.text.endsWith(CSV_CRLF)).toBe(true);
    expect(streamed.text.split(CSV_CRLF).filter((line) => line.length > 0)).toHaveLength(1_201);

    const singleBatch = await readStreamChunks(
      createParticipantsCsvReadableStream(rows.slice(0, 2), 0),
    );
    expect(singleBatch.chunks).toHaveLength(3); // header + 1 + 1
  });
});

describe("organizer-events rate limiter CSV_EXPORT policy", () => {
  it("enforces pro-csv-export-10per5m independently from read/write policies", () => {
    expect(ORGANIZER_EVENTS_RATE_LIMIT_POLICIES.CSV_EXPORT).toEqual({
      policyId: "pro-csv-export-10per5m",
      maxRequests: 10,
      windowMs: 300_000,
    });

    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 10; i += 1) {
      expect(() => assertOrganizerParticipantsCsvExportRateLimit(rl, IDS.owner)).not.toThrow();
    }
    expect(() => assertOrganizerParticipantsCsvExportRateLimit(rl, IDS.owner)).toThrowError(
      OrganizerOpsDomainError,
    );
    try {
      assertOrganizerParticipantsCsvExportRateLimit(rl, IDS.owner);
    } catch (err) {
      expect((err as OrganizerOpsDomainError).httpStatus).toBe(429);
      expect((err as OrganizerOpsDomainError).retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }

    // Read/write and other users remain unaffected
    expect(() => assertOrganizerEventsReadRateLimit(rl, IDS.owner)).not.toThrow();
    expect(() => assertOrganizerEventsWriteRateLimit(rl, IDS.owner)).not.toThrow();
    expect(() => assertOrganizerParticipantsCsvExportRateLimit(rl, IDS.manager)).not.toThrow();
  });
});

describe("exportParticipantsCsv service, repository & route handler", () => {
  it("handles service auth/authz, null repo result, rate limit bypass/enforce and safe logs", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo: ParticipantsCsvRepository = {
      exportEventParticipantsCsv: vi.fn(async () => ({
        eventSlug: "trail-demo",
        rows: [sampleRow()],
        auditLogId: IDS.audit1,
      })),
    };

    const rl = createInMemoryRateLimiter();
    const ok = await exportParticipantsCsv(
      IDS.event1,
      { modalidadId: IDS.mod1, estado: "CONFIRMED" },
      {
        actor: makeActor(IDS.owner, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
        participantsCsvRepository: repo,
        rateLimiter: rl,
        correlationId: IDS.corr1,
        nowUtc: NOW,
      },
    );
    expect(ok.rowCount).toBe(1);
    expect(ok.auditLogId).toBe(IDS.audit1);
    expect(ok.contentDisposition).toBe('attachment; filename="participantes-trail-demo.csv"');

    const logs = stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("\n");
    expect(logs).toContain("organizer_ops.participants.exported_csv");
    expect(logs).not.toContain("corredor@oak-demo.invalid");
    expect(logs).not.toContain("+34600000000");

    // enforceRateLimit: false skips consume
    await exportParticipantsCsv(
      IDS.event1,
      {},
      {
        actor: makeActor(IDS.owner, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
        participantsCsvRepository: repo,
        rateLimiter: rl,
        correlationId: IDS.corr1,
        nowUtc: NOW,
        enforceRateLimit: false,
      },
    );

    // Anonymous / Admin / invalid eventId / no_active_org / not_found / viewer / null repo
    await expect(
      exportParticipantsCsv(
        IDS.event1,
        {},
        {
          actor: createAnonymousActorContext(),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          participantsCsvRepository: repo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 401 });

    await expect(
      exportParticipantsCsv(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.admin, undefined, IDS.org1, "ADMIN"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          participantsCsvRepository: repo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    await expect(
      exportParticipantsCsv(
        "bad-id",
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          participantsCsvRepository: repo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 400, code: "MALFORMED_REQUEST" });

    await expect(
      exportParticipantsCsv(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo({ kind: "no_active_org" }),
          participantsCsvRepository: repo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    await expect(
      exportParticipantsCsv(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo({ kind: "not_found" }),
          participantsCsvRepository: repo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });

    await expect(
      exportParticipantsCsv(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.viewer, "ORG_VIEWER"),
          organizationRepository: makeOrgRepo("ORG_VIEWER"),
          organizerEventsRepository: makeEventsRepo(),
          participantsCsvRepository: repo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const nullRepo: ParticipantsCsvRepository = {
      exportEventParticipantsCsv: vi.fn(async () => null),
    };
    await expect(
      exportParticipantsCsv(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo("ORG_OWNER"),
          organizerEventsRepository: makeEventsRepo(),
          participantsCsvRepository: nullRepo,
          rateLimiter: rl,
          correlationId: IDS.corr1,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });

  it("covers repository SQL paths, 10_000 boundary, 10_001 rejection and fail-closed audit log", async () => {
    // Missing event returns null without querying participants or audit logs
    const missing = makeFakeDbExecutor({ eventSlug: null });
    const missingRes = await createPgParticipantsCsvRepository(
      missing.executor,
    ).exportEventParticipantsCsv({
      actorUserId: IDS.owner,
      actorRole: "ORG_OWNER",
      organizationId: IDS.org1,
      eventId: IDS.event1,
      correlationId: IDS.corr1,
      nowUtc: NOW,
    });
    expect(missingRes).toBeNull();
    expect(missing.queries.some((q) => q.sql.includes("SELECT e.slug"))).toBe(true);
    expect(missing.queries.some((q) => q.sql.includes("FROM public.registrations r"))).toBe(false);
    expect(missing.queries.some((q) => q.sql.includes("INSERT INTO public.audit_logs"))).toBe(
      false,
    );

    // Filtered query with mixed Date/string/null fields
    const filtered = makeFakeDbExecutor({
      eventSlug: "mi-evento",
      dbRows: [
        makeRawDbRow({
          total_cents: 1200,
          confirmed_at_utc: "2026-07-01T10:00:00.000Z",
          anonymized_at_utc: new Date("2026-07-02T10:00:00.000Z"),
        }),
        makeRawDbRow({
          registration_id: "70000000-0000-4000-8000-000000000002",
          confirmed_at_utc: null,
          anonymized_at_utc: null,
        }),
      ],
    });
    const filteredRes = await createPgParticipantsCsvRepository(
      filtered.executor,
    ).exportEventParticipantsCsv({
      actorUserId: IDS.owner,
      actorRole: "ORG_MANAGER",
      organizationId: IDS.org1,
      eventId: IDS.event1,
      modalityId: IDS.mod1,
      status: "CONFIRMED",
      correlationId: IDS.corr1,
      nowUtc: NOW,
    });
    expect(filteredRes?.rows).toHaveLength(2);
    expect(filteredRes?.auditLogId).toBe(IDS.audit1);
    const listQuery = filtered.queries.find((q) => q.sql.includes("FROM public.registrations r"))!;
    expect(listQuery.sql).toContain(
      "ORDER BY r.confirmed_at_utc ASC NULLS LAST, r.created_at_utc ASC, r.id ASC",
    );
    expect(listQuery.params.at(-1)).toBe(MAX_CSV_EXPORT_ROWS + 1);

    // Exactly 10_000 rows succeeds
    const exact10k = makeFakeDbExecutor({
      dbRows: Array.from({ length: MAX_CSV_EXPORT_ROWS }, () => makeRawDbRow()),
    });
    const exact10kRes = await createPgParticipantsCsvRepository(
      exact10k.executor,
    ).exportEventParticipantsCsv({
      actorUserId: IDS.owner,
      actorRole: "ORG_OWNER",
      organizationId: IDS.org1,
      eventId: IDS.event1,
      correlationId: IDS.corr1,
      nowUtc: NOW,
    });
    expect(exact10kRes?.rows).toHaveLength(MAX_CSV_EXPORT_ROWS);

    // 10_001 rows throws 422 CSV_EXPORT_LIMIT_EXCEEDED and skips audit insert
    const over10k = makeFakeDbExecutor({
      dbRows: Array.from({ length: MAX_CSV_EXPORT_ROWS + 1 }, () => makeRawDbRow()),
    });
    await expect(
      createPgParticipantsCsvRepository(over10k.executor).exportEventParticipantsCsv({
        actorUserId: IDS.owner,
        actorRole: "ORG_OWNER",
        organizationId: IDS.org1,
        eventId: IDS.event1,
        correlationId: IDS.corr1,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422, code: "CSV_EXPORT_LIMIT_EXCEEDED" });
    expect(over10k.queries.some((q) => q.sql.includes("INSERT INTO public.audit_logs"))).toBe(
      false,
    );

    // Audit insert returning no id fails closed
    const emptyAudit = makeFakeDbExecutor({ dbRows: [makeRawDbRow()], auditReturningId: null });
    await expect(
      createPgParticipantsCsvRepository(emptyAudit.executor).exportEventParticipantsCsv({
        actorUserId: IDS.owner,
        actorRole: "ORG_OWNER",
        organizationId: IDS.org1,
        eventId: IDS.event1,
        correlationId: IDS.corr1,
        nowUtc: NOW,
      }),
    ).rejects.toThrow("Audit log insert did not return an identifier.");

    // Direct helper rejects forbidden PII metadata key
    const fakeTx: DbTransaction = {
      async query() {
        throw new Error("should not execute");
      },
    };
    await expect(
      insertParticipantsExportAuditLog(fakeTx, {
        createdAtUtc: NOW.toISOString(),
        correlationId: IDS.corr1,
        actorId: IDS.owner,
        actorRole: "ORG_OWNER",
        organizationId: IDS.org1,
        eventId: IDS.event1,
        metadataSafe: { email: "nope@oak-demo.invalid" },
      }),
    ).rejects.toBeInstanceOf(PiiViolationError);
  });

  it("wires executeExportEventParticipantsCsvRoute and Next.js GET route handler cleanly", async () => {
    const repo: ParticipantsCsvRepository = {
      exportEventParticipantsCsv: vi.fn(async () => ({
        eventSlug: "Carrera Sierra 2027",
        rows: [sampleRow()],
        auditLogId: IDS.audit1,
      })),
    };
    const request = new Request(
      `http://localhost:3000/api/v1/pro/events/${IDS.event1}/participants/export.csv`,
      { headers: { "x-correlation-id": IDS.corr1 } },
    );

    const res = await executeExportEventParticipantsCsvRoute(request, IDS.event1, {
      actor: makeActor(IDS.owner, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
      participantsCsvRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      nowUtc: NOW,
    });
    expect(res.kind).toBe("csv");
    if (res.kind === "csv") {
      expect(res.status).toBe(200);
      expect(res.headers["Content-Type"]).toBe("text/csv; charset=utf-8");
      expect(res.headers["Content-Disposition"]).toBe(
        'attachment; filename="participantes-carrera-sierra-2027.csv"',
      );
      expect(res.headers["Cache-Control"]).toBe("no-store");
      expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
      expect(res.headers.Vary).toBe("Cookie");
      expect(res.headers["x-correlation-id"]).toBe(IDS.corr1);
      expect(res.headers["x-oak-correlation-id"]).toBe(IDS.corr1);
      const body = await readStreamChunks(res.stream);
      expect(body.text).toContain("OAK-TEST-001");
    }

    const errRes = await executeExportEventParticipantsCsvRoute(
      new Request(
        `http://localhost:3000/api/v1/pro/events/${IDS.event1}/participants/export.csv?estado=DRAFT`,
        { headers: { "x-correlation-id": IDS.corr1 } },
      ),
      IDS.event1,
      {
        actor: makeActor(IDS.owner, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
        participantsCsvRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        nowUtc: NOW,
      },
    );
    expect(errRes.kind).toBe("error");
    expect(errRes.status).toBe(422);

    // Invoke Next.js Route Handler directly (error branch without real session -> 401/500 fail-closed)
    const nextRes = await exportCsvRouteGet(request, {
      params: Promise.resolve({ eventId: IDS.event1 }),
    });
    expect(nextRes.status).toBeGreaterThanOrEqual(401);
    expect(nextRes.headers.get("cache-control")).toBe("no-store");
  });
});
