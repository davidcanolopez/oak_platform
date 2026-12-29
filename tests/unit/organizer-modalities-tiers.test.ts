import { describe, expect, it, vi } from "vitest";
import {
  buildAuthenticatedActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import type { OrganizationRepository } from "@/modules/organization";
import {
  createPgOrganizerEventsRepository,
  executeUpdateEventDraftRoute,
  OrganizerOpsDomainError,
  planModalitiesAndTiersSync,
  requireValidPriceTierTotalCents,
  type ExistingModalityState,
  type ExistingPriceTierState,
} from "@/modules/organizer-ops";
import {
  CreateEventDraftRequestSchema,
  UpdateEventDraftRequestSchema,
  type ModalityInput,
} from "@/shared/contracts/organizer-ops";
import type { DbExecutor } from "@/shared/infrastructure/db";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-28T10:00:00.000Z");
const CORRELATION_ID = "c5030000-0000-4000-8000-000000000001";
const ORG_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_1 = "40000000-0000-4000-8000-000000000004";
const USER_OWNER = "20000000-0000-4000-8000-000000000003";
const MOD_1 = "50000000-0000-4000-8000-000000000001";
const MOD_2 = "50000000-0000-4000-8000-000000000002";
const MOD_FOREIGN = "50000000-0000-4000-8000-000000000099";
const TIER_1 = "60000000-0000-4000-8000-000000000001";
const TIER_2 = "60000000-0000-4000-8000-000000000002";
const TIER_3 = "60000000-0000-4000-8000-000000000003";
const TIER_FOREIGN = "60000000-0000-4000-8000-000000000099";

function makeTierInput(overrides?: Partial<ModalityInput["priceTiers"][number]>) {
  return {
    label: "General",
    amountCents: 2000,
    managementFeeCents: 150,
    currency: "EUR" as const,
    validFromUtc: "2026-12-01T00:00:00Z",
    validUntilUtc: "2027-05-30T21:59:59Z",
    maxQuantity: 100,
    ...overrides,
  };
}

function makeModalityInput(overrides?: Partial<ModalityInput>): ModalityInput {
  return {
    name: "Trail 12K",
    distanceMeters: 12000,
    elevationGainMeters: 450,
    level: "MEDIO",
    timeLimitMinutes: 180,
    capacityLimit: 100,
    priceTiers: [makeTierInput()],
    ...overrides,
  };
}

function makeExistingModality(overrides?: Partial<ExistingModalityState>): ExistingModalityState {
  return {
    id: MOD_1,
    name: "Trail 12K",
    distanceMeters: 12000,
    elevationGainMeters: 450,
    level: "MEDIO",
    timeLimitMinutes: 180,
    capacityLimit: 100,
    reservedCount: 0,
    ...overrides,
  };
}

function makeExistingTier(overrides?: Partial<ExistingPriceTierState>): ExistingPriceTierState {
  return {
    id: TIER_1,
    eventModalityId: MOD_1,
    label: "General",
    amountCents: 2000,
    managementFeeCents: 150,
    totalCents: 2150,
    currency: "EUR",
    validFromUtc: "2026-12-01T00:00:00Z",
    validUntilUtc: "2027-05-30T21:59:59Z",
    maxQuantity: 100,
    ...overrides,
  };
}

function ownerActor(): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId: USER_OWNER,
    platformRole: "ATHLETE",
    mfaVerified: false,
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: [
      { organizationId: ORG_1, slug: "club-1", displayName: "Club 1", orgRole: "ORG_OWNER" },
    ],
    nowUtc: NOW,
  });
}

function makeOrgRepo(): OrganizationRepository {
  return {
    listActiveOrganizationsForUser: vi.fn().mockResolvedValue([]),
    getActorMembershipForOrganization: vi.fn().mockResolvedValue({
      organizationId: ORG_1,
      orgRole: "ORG_OWNER",
      status: "ACTIVE",
      slug: "club-1",
      displayName: "Club 1",
    }),
    findPublicOrganizationSummary: vi.fn().mockResolvedValue(null),
    listOrganizationMembers: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
    createInvitation: vi.fn(),
    acceptInvitation: vi.fn(),
    revokeMembership: vi.fn(),
    reinviteMembership: vi.fn(),
    expireStaleInvitations: vi.fn(),
  };
}

describe("P5-003 Zod validation gaps (AMB-P503-01)", () => {
  it("rejects duplicate modality names (case-insensitive trimmed), duplicate IDs, and invalid tier bounds in PATCH", () => {
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({ name: "Trail 12K" }),
          makeModalityInput({ name: "  trail 12k  " }),
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({ id: MOD_1, name: "Mod A" }),
          makeModalityInput({ id: MOD_1.toUpperCase(), name: "Mod B" }),
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({
            id: MOD_1,
            name: "Mod A",
            priceTiers: [
              makeTierInput({ id: TIER_1, label: "Early" }),
              makeTierInput({ id: TIER_1.toUpperCase(), label: "General" }),
            ],
          }),
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({
            id: MOD_1,
            name: "Mod A",
            priceTiers: [makeTierInput({ id: TIER_1, label: "General" })],
          }),
          makeModalityInput({
            id: MOD_2,
            name: "Mod B",
            priceTiers: [makeTierInput({ id: TIER_1, label: "General" })],
          }),
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({
            priceTiers: [
              makeTierInput({ label: "General" }),
              makeTierInput({ label: "  general " }),
            ],
          }),
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({
            capacityLimit: 50,
            priceTiers: [makeTierInput({ maxQuantity: 51 })],
          }),
        ],
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [
          makeModalityInput({
            priceTiers: [
              makeTierInput({
                validFromUtc: "2027-06-02T00:00:00Z",
                validUntilUtc: "2027-06-01T00:00:00Z",
              }),
            ],
          }),
        ],
      }).success,
    ).toBe(false);
    expect(UpdateEventDraftRequestSchema.safeParse({ modalities: [] }).success).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        modalities: [makeModalityInput()],
        unexpected: true,
      }).success,
    ).toBe(false);
    expect(
      CreateEventDraftRequestSchema.safeParse({
        slug: "trail-dup-tier-id-2027",
        title: "Trail Dup Tier ID",
        discipline: "trail",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-06-10T08:00:00Z",
        registrationClosesAtUtc: "2027-06-08T08:00:00Z",
        modalities: [
          makeModalityInput({
            id: MOD_1.toUpperCase(),
            name: "Mod A",
            priceTiers: [makeTierInput({ id: TIER_1.toUpperCase() })],
          }),
          makeModalityInput({
            id: MOD_2.toUpperCase(),
            name: "Mod B",
            priceTiers: [makeTierInput({ id: TIER_1 })],
          }),
        ],
      }).success,
    ).toBe(false);
    const parsed = UpdateEventDraftRequestSchema.parse({
      modalities: [
        makeModalityInput({
          id: MOD_1.toUpperCase(),
          priceTiers: [makeTierInput({ id: TIER_1.toUpperCase() })],
        }),
      ],
    });
    expect(parsed.modalities?.[0]?.id).toBe(MOD_1);
    expect(parsed.modalities?.[0]?.priceTiers[0]?.id).toBe(TIER_1);
  });

  it("returns HTTP 422 via executeUpdateEventDraftRoute for invalid modalities payloads", async () => {
    const req = new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`, {
      method: "PATCH",
      headers: {
        Origin: APP_URL,
        Host: "localhost:3000",
        "Content-Type": "application/json",
        "x-correlation-id": CORRELATION_ID,
      },
      body: JSON.stringify({
        modalities: [
          makeModalityInput({ name: "Trail 10K" }),
          makeModalityInput({ name: "trail 10k" }),
        ],
      }),
    });
    const res = await executeUpdateEventDraftRoute(req, EVENT_1, {
      actor: ownerActor(),
      organizationRepository: makeOrgRepo(),
      organizerEventsRepository: {
        listOrganizationEvents: vi.fn(),
        createEventDraft: vi.fn(),
        findEventOwnershipHeader: vi.fn(),
        getOrganizerEventPrivateDetail: vi.fn(),
        updateEventEditableFields: vi.fn(),
        getOrganizerEventPreview: vi.fn(),
      },
      rateLimiter: createInMemoryRateLimiter(),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: NOW,
    });
    expect(res.status).toBe(422);
  });
});
describe("P5-003 pure planner planModalitiesAndTiersSync (INV-10 / AC-J06-05)", () => {
  it("computes create/update/delete plan and capacity totals cleanly", () => {
    const plan = planModalitiesAndTiersSync({
      existingModalities: [
        makeExistingModality({ id: MOD_1, name: "10K", capacityLimit: 100, reservedCount: 5 }),
        makeExistingModality({ id: MOD_2, name: "20K", capacityLimit: 80, reservedCount: 0 }),
      ],
      existingPriceTiers: [
        makeExistingTier({
          id: TIER_1,
          eventModalityId: MOD_1,
          label: "General",
          amountCents: 2000,
        }),
        makeExistingTier({ id: TIER_2, eventModalityId: MOD_1, label: "Promo", amountCents: 1500 }),
        makeExistingTier({
          id: TIER_3,
          eventModalityId: MOD_2,
          label: "General",
          amountCents: 3000,
        }),
      ],
      activeRegistrationCountsByModality: new Map([[MOD_1, 5]]),
      activeRegistrationCountsByTier: new Map([[TIER_1, 5]]),
      incomingModalities: [
        makeModalityInput({
          id: MOD_1,
          name: "10K Ampliado",
          capacityLimit: 150,
          priceTiers: [
            makeTierInput({
              id: TIER_1,
              label: "General Actualizado",
              amountCents: 2000,
              managementFeeCents: 150,
              maxQuantity: 120,
              validUntilUtc: "2027-06-01T00:00:00Z",
            }),
            makeTierInput({ label: "Tardío", amountCents: 2800, maxQuantity: 50 }),
          ],
        }),
        makeModalityInput({
          name: "Vertical 5K",
          capacityLimit: 60,
          priceTiers: [makeTierInput({ label: "Única", amountCents: 1800, maxQuantity: 60 })],
        }),
      ],
    });
    expect(plan.modalitiesToDeleteIds).toEqual([MOD_2]);
    expect(plan.modalitiesToCreate).toHaveLength(1);
    expect(plan.modalitiesToUpdate).toHaveLength(1);
    expect(plan.modalitiesToUpdate[0]?.priceTiersToDeleteIds).toEqual([TIER_2]);
    expect(plan.modalitiesToUpdate[0]?.priceTiersToCreate).toHaveLength(1);
    expect(plan.modalitiesToUpdate[0]?.priceTiersToUpdate[0]?.totalCents).toBe(2150);
    expect(plan.totalCapacityBefore).toBe(180);
    expect(plan.totalCapacityAfter).toBe(210);
  });

  it("handles existing modality without price tiers and overflow validation", () => {
    const plan = planModalitiesAndTiersSync({
      existingModalities: [makeExistingModality({ id: MOD_1 })],
      existingPriceTiers: [],
      activeRegistrationCountsByModality: new Map(),
      activeRegistrationCountsByTier: new Map(),
      incomingModalities: [
        makeModalityInput({ id: MOD_1, priceTiers: [makeTierInput({ label: "Nuevo" })] }),
      ],
    });
    expect(plan.modalitiesToUpdate[0]?.priceTiersToDeleteIds).toEqual([]);
    expect(plan.modalitiesToUpdate[0]?.priceTiersToCreate).toHaveLength(1);
    expect(() => requireValidPriceTierTotalCents(2_147_483_647, 1)).toThrow(
      OrganizerOpsDomainError,
    );
  });

  it("enforces anti-IDOR 404 on unknown/cross-modality modality and priceTier IDs", () => {
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map(),
        activeRegistrationCountsByTier: new Map(),
        incomingModalities: [makeModalityInput({ id: MOD_FOREIGN })],
      }),
    ).toThrow(expect.objectContaining({ httpStatus: 404, code: "NOT_FOUND" }));

    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map(),
        activeRegistrationCountsByTier: new Map(),
        incomingModalities: [
          makeModalityInput({ id: undefined, priceTiers: [makeTierInput({ id: TIER_1 })] }),
        ],
      }),
    ).toThrow(expect.objectContaining({ httpStatus: 404, code: "NOT_FOUND" }));

    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [
          makeExistingModality({ id: MOD_1 }),
          makeExistingModality({ id: MOD_2, name: "20K" }),
        ],
        existingPriceTiers: [
          makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 }),
          makeExistingTier({ id: TIER_2, eventModalityId: MOD_2 }),
        ],
        activeRegistrationCountsByModality: new Map(),
        activeRegistrationCountsByTier: new Map(),
        incomingModalities: [
          makeModalityInput({ id: MOD_1, priceTiers: [makeTierInput({ id: TIER_2 })] }),
        ],
      }),
    ).toThrow(expect.objectContaining({ httpStatus: 404, code: "NOT_FOUND" }));

    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map(),
        activeRegistrationCountsByTier: new Map(),
        incomingModalities: [
          makeModalityInput({ id: MOD_1, priceTiers: [makeTierInput({ id: TIER_FOREIGN })] }),
        ],
      }),
    ).toThrow(expect.objectContaining({ httpStatus: 404, code: "NOT_FOUND" }));
  });

  it("enforces 409 EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS for capacity, maxQuantity, immutable prices, and deletions", () => {
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1, reservedCount: 10 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map([[MOD_1, 10]]),
        activeRegistrationCountsByTier: new Map([[TIER_1, 10]]),
        incomingModalities: [
          makeModalityInput({
            id: MOD_1,
            capacityLimit: 9,
            priceTiers: [makeTierInput({ id: TIER_1, maxQuantity: 9 })],
          }),
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
      }),
    );
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1, reservedCount: 0 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map([[MOD_1, 3]]),
        activeRegistrationCountsByTier: new Map([[TIER_1, 3]]),
        incomingModalities: [
          makeModalityInput({
            id: MOD_1,
            capacityLimit: 2,
            priceTiers: [makeTierInput({ id: TIER_1, maxQuantity: 2 })],
          }),
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
      }),
    );
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1, reservedCount: 4 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map([[MOD_1, 4]]),
        activeRegistrationCountsByTier: new Map([[TIER_1, 4]]),
        incomingModalities: [
          makeModalityInput({
            id: MOD_1,
            capacityLimit: 100,
            priceTiers: [makeTierInput({ id: TIER_1, maxQuantity: 3 })],
          }),
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
      }),
    );
    try {
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1, reservedCount: 2 })],
        existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
        activeRegistrationCountsByModality: new Map([[MOD_1, 2]]),
        activeRegistrationCountsByTier: new Map([[TIER_1, 2]]),
        incomingModalities: [
          makeModalityInput({
            id: MOD_1,
            priceTiers: [
              makeTierInput({
                id: TIER_1,
                amountCents: 2500,
                managementFeeCents: 300,
                currency: "USD" as unknown as "EUR",
              }),
            ],
          }),
        ],
      });
      expect.unreachable("Expected price immutability conflict");
    } catch (error) {
      expect(error).toBeInstanceOf(OrganizerOpsDomainError);
      const domainError = error as OrganizerOpsDomainError;
      expect(domainError.httpStatus).toBe(409);
      expect(domainError.code).toBe("EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS");
      expect(domainError.fieldErrors).toHaveLength(3);
    }
    const freeEditPlan = planModalitiesAndTiersSync({
      existingModalities: [makeExistingModality({ id: MOD_1, reservedCount: 0 })],
      existingPriceTiers: [makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 })],
      activeRegistrationCountsByModality: new Map(),
      activeRegistrationCountsByTier: new Map(),
      incomingModalities: [
        makeModalityInput({
          id: MOD_1,
          priceTiers: [makeTierInput({ id: TIER_1, amountCents: 3500, managementFeeCents: 200 })],
        }),
      ],
    });
    expect(freeEditPlan.modalitiesToUpdate[0]?.priceTiersToUpdate[0]?.totalCents).toBe(3700);
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [makeExistingModality({ id: MOD_1, reservedCount: 1 })],
        existingPriceTiers: [
          makeExistingTier({ id: TIER_1, eventModalityId: MOD_1, label: "A" }),
          makeExistingTier({ id: TIER_2, eventModalityId: MOD_1, label: "B" }),
        ],
        activeRegistrationCountsByModality: new Map([[MOD_1, 1]]),
        activeRegistrationCountsByTier: new Map([[TIER_2, 1]]),
        incomingModalities: [
          makeModalityInput({ id: MOD_1, priceTiers: [makeTierInput({ id: TIER_1, label: "A" })] }),
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
      }),
    );
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [
          makeExistingModality({ id: MOD_1, reservedCount: 1 }),
          makeExistingModality({ id: MOD_2, name: "20K", reservedCount: 0 }),
        ],
        existingPriceTiers: [
          makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 }),
          makeExistingTier({ id: TIER_3, eventModalityId: MOD_2 }),
        ],
        activeRegistrationCountsByModality: new Map(),
        activeRegistrationCountsByTier: new Map(),
        incomingModalities: [
          makeModalityInput({
            id: MOD_2,
            name: "20K",
            priceTiers: [makeTierInput({ id: TIER_3 })],
          }),
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
      }),
    );
    expect(() =>
      planModalitiesAndTiersSync({
        existingModalities: [
          makeExistingModality({ id: MOD_1, reservedCount: 0 }),
          makeExistingModality({ id: MOD_2, name: "20K", reservedCount: 0 }),
        ],
        existingPriceTiers: [
          makeExistingTier({ id: TIER_1, eventModalityId: MOD_1 }),
          makeExistingTier({ id: TIER_3, eventModalityId: MOD_2 }),
        ],
        activeRegistrationCountsByModality: new Map([[MOD_1, 2]]),
        activeRegistrationCountsByTier: new Map([[TIER_1, 2]]),
        incomingModalities: [
          makeModalityInput({
            id: MOD_2,
            name: "20K",
            priceTiers: [makeTierInput({ id: TIER_3 })],
          }),
        ],
      }),
    ).toThrow(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
      }),
    );
  });
});
describe("P5-003 repository lock ordering and error mapping", () => {
  const baseEventRow = {
    id: EVENT_1,
    organization_id: ORG_1,
    slug: "trail-sync-test-2027",
    title: "Trail Sync Test",
    discipline: "trail",
    status: "DRAFT",
    region: "Comunidad de Madrid",
    municipality: "Madrid",
    location_name: "Casa de Campo",
    starts_at_utc: "2027-06-01T08:00:00.000Z",
    registration_closes_at_utc: "2027-05-30T21:59:59.000Z",
    timezone: "Europe/Madrid",
    regulation_summary: "Reglamento",
    cancellation_policy_summary: "Cancelación",
    public_contact_email: "org@oak-demo.invalid",
  };
  const privateOpsRow = {
    event_id: EVENT_1,
    organization_id: ORG_1,
    internal_notes: "Privado",
    private_ops_contact_email: null,
    private_ops_phone: null,
    commercial_notes: "",
    updated_at_utc: NOW,
  };

  function makeExecutor(
    handler: (
      sql: string,
      params: readonly unknown[],
    ) => Promise<{ rows: Record<string, unknown>[] }>,
  ): DbExecutor {
    return {
      query: vi.fn((sql: string, params: readonly unknown[] = []) => handler(sql, params)),
      transaction: async <T>(
        fn: (tx: {
          query: (
            sql: string,
            params?: readonly unknown[],
          ) => Promise<{ rows: Record<string, unknown>[] }>;
        }) => Promise<T>,
      ): Promise<T> =>
        fn({
          query: (sql: string, params: readonly unknown[] = []) => handler(sql, params),
        }),
      close: async () => undefined,
    } as unknown as DbExecutor;
  }

  it("enforces lock order events -> event_modalities ORDER BY id ASC -> price_tiers ORDER BY id ASC -> event_private_ops, swaps names/labels, and emits both audit logs", async () => {
    const queries: string[] = [];
    const auditActions: string[] = [];
    const repo = createPgOrganizerEventsRepository(
      makeExecutor(async (sql, params) => {
        queries.push(sql);
        if (sql.includes("FROM public.organizations")) return { rows: [{ status: "ACTIVE" }] };
        if (sql.includes("FROM public.events e") && sql.includes("FOR UPDATE")) {
          return { rows: [baseEventRow] };
        }
        if (sql.includes("FROM public.event_modalities") && sql.includes("FOR UPDATE")) {
          return {
            rows: [
              {
                id: MOD_1,
                name: "10K",
                distance_meters: 10000,
                elevation_gain_meters: 100,
                level: "INICIACION",
                time_limit_minutes: 120,
                capacity_limit: 100,
                reserved_count: 0,
              },
              {
                id: MOD_2,
                name: "20K",
                distance_meters: 20000,
                elevation_gain_meters: 300,
                level: "MEDIO",
                time_limit_minutes: 200,
                capacity_limit: 80,
                reserved_count: 0,
              },
            ],
          };
        }
        if (sql.includes("FROM public.price_tiers") && sql.includes("FOR UPDATE")) {
          return {
            rows: [
              {
                id: TIER_1,
                event_modality_id: MOD_1,
                label: "Early",
                amount_cents: 1500,
                management_fee_cents: 100,
                total_cents: 1600,
                currency: "EUR",
                valid_from_utc: "2026-12-01T00:00:00Z",
                valid_until_utc: "2027-01-01T00:00:00Z",
                max_quantity: 40,
              },
              {
                id: TIER_2,
                event_modality_id: MOD_1,
                label: "General",
                amount_cents: 2000,
                management_fee_cents: 100,
                total_cents: 2100,
                currency: "EUR",
                valid_from_utc: "2027-01-02T00:00:00Z",
                valid_until_utc: "2027-05-30T21:59:59Z",
                max_quantity: 100,
              },
              {
                id: TIER_3,
                event_modality_id: MOD_2,
                label: "General",
                amount_cents: 2500,
                management_fee_cents: 100,
                total_cents: 2600,
                currency: "EUR",
                valid_from_utc: "2026-12-01T00:00:00Z",
                valid_until_utc: "2027-05-30T21:59:59Z",
                max_quantity: 80,
              },
            ],
          };
        }
        if (sql.includes("FROM public.registrations")) return { rows: [] };
        if (sql.includes("FROM public.event_private_ops")) return { rows: [privateOpsRow] };
        if (sql.includes("INSERT INTO public.audit_logs")) {
          auditActions.push(String(params[5]));
          return { rows: [] };
        }
        if (sql.includes("FROM public.events e")) return { rows: [baseEventRow] };
        if (sql.includes("FROM public.event_modalities em")) {
          return {
            rows: [
              {
                id: MOD_1,
                name: "20K",
                distance_meters: 10000,
                elevation_gain_meters: 100,
                level: "INICIACION",
                time_limit_minutes: 120,
                capacity_limit: 100,
                reserved_count: 0,
              },
            ],
          };
        }
        if (sql.includes("FROM public.price_tiers pt")) {
          return {
            rows: [
              {
                id: TIER_1,
                event_modality_id: MOD_1,
                label: "General",
                amount_cents: 1500,
                management_fee_cents: 100,
                total_cents: 1600,
                currency: "EUR",
                valid_from_utc: "2026-12-01T00:00:00Z",
                valid_until_utc: "2027-05-30T21:59:59Z",
                max_quantity: 40,
              },
            ],
          };
        }
        return { rows: [] };
      }),
    );

    await repo.updateEventEditableFields({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      eventId: EVENT_1,
      organizationId: ORG_1,
      payload: {
        title: "Título Editado",
        privateOps: { internalNotes: "Nota" },
        modalities: [
          makeModalityInput({
            id: MOD_1,
            name: "20K",
            priceTiers: [
              makeTierInput({ id: TIER_1, label: "General", maxQuantity: 40 }),
              makeTierInput({ id: TIER_2, label: "Early", maxQuantity: 100 }),
            ],
          }),
          makeModalityInput({
            id: MOD_2,
            name: "10K",
            capacityLimit: 80,
            priceTiers: [makeTierInput({ id: TIER_3, label: "General", maxQuantity: 80 })],
          }),
        ],
      },
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });

    const idxEventsLock = queries.findIndex(
      (q) => q.includes("FROM public.events e") && q.includes("FOR UPDATE"),
    );
    const idxModsLock = queries.findIndex(
      (q) =>
        q.includes("FROM public.event_modalities") &&
        q.includes("ORDER BY id ASC") &&
        q.includes("FOR UPDATE"),
    );
    const idxTiersLock = queries.findIndex(
      (q) =>
        q.includes("FROM public.price_tiers") &&
        q.includes("ORDER BY id ASC") &&
        q.includes("FOR UPDATE"),
    );
    const idxPrivateOpsLock = queries.findIndex(
      (q) => q.includes("FROM public.event_private_ops") && q.includes("FOR UPDATE"),
    );
    expect(idxEventsLock).toBeGreaterThan(-1);
    expect(idxModsLock).toBeGreaterThan(idxEventsLock);
    expect(idxTiersLock).toBeGreaterThan(idxModsLock);
    expect(idxPrivateOpsLock).toBeGreaterThan(idxTiersLock);
    expect(auditActions).toEqual(["EVENT_UPDATED", "EVENT_CAPACITY_UPDATED"]);
  });

  it("handles modalities-only PATCH, 0 existing modalities, terminal state, 23503, 23505, and non-PG errors", async () => {
    const auditActions: string[] = [];
    const zeroModsRepo = createPgOrganizerEventsRepository(
      makeExecutor(async (sql, params) => {
        if (sql.includes("FROM public.organizations")) return { rows: [{ status: "ACTIVE" }] };
        if (sql.includes("FROM public.events e") && sql.includes("FOR UPDATE")) {
          return { rows: [baseEventRow] };
        }
        if (sql.includes("INSERT INTO public.event_modalities")) return { rows: [{ id: MOD_1 }] };
        if (sql.includes("INSERT INTO public.audit_logs")) {
          auditActions.push(String(params[5]));
          return { rows: [] };
        }
        if (sql.includes("FROM public.events e")) return { rows: [baseEventRow] };
        if (sql.includes("FROM public.event_private_ops")) return { rows: [privateOpsRow] };
        return { rows: [] };
      }),
    );
    await zeroModsRepo.updateEventEditableFields({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      eventId: EVENT_1,
      organizationId: ORG_1,
      payload: { modalities: [makeModalityInput()] },
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(auditActions).toEqual(["EVENT_CAPACITY_UPDATED"]);

    const terminalRepo = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) return { rows: [{ status: "ACTIVE" }] };
        if (sql.includes("FROM public.events e") && sql.includes("FOR UPDATE")) {
          return { rows: [{ ...baseEventRow, status: "COMPLETED" }] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      terminalRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput()] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });

    const makeDeleteRepo = (errToThrow: unknown) =>
      createPgOrganizerEventsRepository(
        makeExecutor(async (sql) => {
          if (sql.includes("FROM public.organizations")) return { rows: [{ status: "ACTIVE" }] };
          if (sql.includes("FROM public.events e") && sql.includes("FOR UPDATE")) {
            return { rows: [baseEventRow] };
          }
          if (sql.includes("FROM public.event_modalities") && sql.includes("FOR UPDATE")) {
            return {
              rows: [
                {
                  id: MOD_1,
                  name: "10K",
                  distance_meters: 10000,
                  elevation_gain_meters: 100,
                  level: "INICIACION",
                  time_limit_minutes: 120,
                  capacity_limit: 100,
                  reserved_count: 0,
                },
              ],
            };
          }
          if (sql.includes("FROM public.price_tiers") && sql.includes("FOR UPDATE")) {
            return {
              rows: [
                {
                  id: TIER_1,
                  event_modality_id: MOD_1,
                  label: "General",
                  amount_cents: 1500,
                  management_fee_cents: 100,
                  total_cents: 1600,
                  currency: "EUR",
                  valid_from_utc: "2026-12-01T00:00:00Z",
                  valid_until_utc: "2027-05-30T21:59:59Z",
                  max_quantity: 100,
                },
              ],
            };
          }
          if (sql.includes("DELETE FROM public.price_tiers")) throw errToThrow;
          return { rows: [] };
        }),
      );
    await expect(
      makeDeleteRepo(
        Object.assign(new Error("RAW_PG_DETAIL_registrations_tier_modality_fk"), { code: "23503" }),
      ).updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput({ name: "Nueva" })] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const domainError = error as OrganizerOpsDomainError;
      return (
        domainError.httpStatus === 409 &&
        domainError.code === "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS" &&
        !domainError.userMessageEs.includes("RAW_PG_DETAIL")
      );
    });
    await expect(
      makeDeleteRepo(
        Object.assign(new Error("RAW_PG_RESTRICT_registrations_price_tier_id_fkey"), {
          code: "23001",
        }),
      ).updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput({ name: "Nueva" })] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const domainError = error as OrganizerOpsDomainError;
      return (
        domainError.httpStatus === 409 &&
        domainError.code === "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS" &&
        !domainError.userMessageEs.includes("RAW_PG_RESTRICT")
      );
    });
    await expect(
      makeDeleteRepo("unexpected-non-object").updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput({ name: "Nueva" })] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toBe("unexpected-non-object");

    const makeWriteRepo = (errToThrow: unknown) =>
      createPgOrganizerEventsRepository(
        makeExecutor(async (sql) => {
          if (sql.includes("FROM public.organizations")) return { rows: [{ status: "ACTIVE" }] };
          if (sql.includes("FROM public.events e") && sql.includes("FOR UPDATE")) {
            return { rows: [baseEventRow] };
          }
          if (sql.includes("FROM public.event_modalities") && sql.includes("FOR UPDATE")) {
            return { rows: [] };
          }
          if (sql.includes("INSERT INTO public.event_modalities")) throw errToThrow;
          return { rows: [] };
        }),
      );
    await expect(
      makeWriteRepo(
        Object.assign(new Error("unique raw"), { code: "23505" }),
      ).updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput()] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });
    await expect(
      makeWriteRepo(new Error("write boom")).updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput()] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toThrow("write boom");
    await expect(
      makeWriteRepo({ code: 23505 }).updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { modalities: [makeModalityInput()] },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toEqual({ code: 23505 });

    const aggRepo = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) return { rows: [{ status: "ACTIVE" }] };
        if (sql.includes("FROM public.events e") && sql.includes("FOR UPDATE")) {
          return { rows: [baseEventRow] };
        }
        if (sql.includes("FROM public.event_modalities") && sql.includes("FOR UPDATE")) {
          return {
            rows: [
              {
                id: MOD_1,
                name: "10K",
                distance_meters: 10000,
                elevation_gain_meters: 100,
                level: "INICIACION",
                time_limit_minutes: 120,
                capacity_limit: 100,
                reserved_count: 5,
              },
            ],
          };
        }
        if (sql.includes("FROM public.price_tiers") && sql.includes("FOR UPDATE")) {
          return {
            rows: [
              {
                id: TIER_1,
                event_modality_id: MOD_1,
                label: "Early",
                amount_cents: 1500,
                management_fee_cents: 100,
                total_cents: 1600,
                currency: "EUR",
                valid_from_utc: "2026-12-01T00:00:00Z",
                valid_until_utc: "2027-01-01T00:00:00Z",
                max_quantity: 50,
              },
              {
                id: TIER_2,
                event_modality_id: MOD_1,
                label: "General",
                amount_cents: 2000,
                management_fee_cents: 100,
                total_cents: 2100,
                currency: "EUR",
                valid_from_utc: "2027-01-02T00:00:00Z",
                valid_until_utc: "2027-05-30T21:59:59Z",
                max_quantity: 100,
              },
            ],
          };
        }
        if (sql.includes("FROM public.registrations")) {
          return {
            rows: [
              { event_modality_id: MOD_1, price_tier_id: TIER_1, active_count: 2 },
              { event_modality_id: MOD_1, price_tier_id: TIER_2, active_count: 3 },
            ],
          };
        }
        return { rows: [] };
      }),
    );
    await expect(
      aggRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: {
          modalities: [
            makeModalityInput({
              id: MOD_1,
              capacityLimit: 4,
              priceTiers: [
                makeTierInput({ id: TIER_1, label: "Early", maxQuantity: 4 }),
                makeTierInput({ id: TIER_2, label: "General", maxQuantity: 4 }),
              ],
            }),
          ],
        },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({
      httpStatus: 409,
      code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    });
  });
});
