import { describe, expect, it } from "vitest";
import {
  assertPatchPayloadDoesNotMutateStatus,
  buildEventPreviewFromProjection,
  canonicalizeMadridMunicipality,
  collectPatchedFieldKeys,
  computePriceTierTotalCents,
  evaluatePublishChecklist,
  hasDisallowedMultilineControlChars,
  hasSingleLineControlOrHtmlChars,
  isPlainJsonObject,
  OrganizerOpsDomainError,
  PG_INT32_MAX,
  resolveEffectivePublicContactEmail,
  toNullableTrimmedText,
  validateEventScheduleWindow,
} from "@/modules/organizer-ops";
import {
  CreateEventDraftRequestSchema,
  EventPrivateOpsInputSchema,
  OrganizerEventPreviewSchema,
  ProEventListQuerySchema,
  UpdateEventDraftRequestSchema,
} from "@/shared/contracts/organizer-ops";

const NOW = new Date("2026-12-27T12:00:00.000Z");

const VALID_DRAFT_PAYLOAD = {
  slug: "trail-sierra-norte-2027",
  title: "Trail Sierra Norte 2027",
  discipline: "trail" as const,
  municipality: "san lorenzo de el escorial",
  locationName: "Parque de la Herrería",
  startsAtUtc: "2027-05-10T07:30:00Z",
  registrationClosesAtUtc: "2027-05-08T21:59:59Z",
  regulationSummary: "Material obligatorio: cortavientos y vaso reutilizable.",
  cancellationPolicySummary: "Reembolso completo hasta 14 días antes.",
  modalities: [
    {
      name: "Trail 18K",
      distanceMeters: 18000,
      elevationGainMeters: 850,
      level: "MEDIO" as const,
      timeLimitMinutes: 240,
      capacityLimit: 200,
      priceTiers: [
        {
          label: "General",
          amountCents: 2500,
          managementFeeCents: 180,
          currency: "EUR" as const,
          validFromUtc: "2026-12-01T00:00:00Z",
          validUntilUtc: "2027-05-08T21:59:59Z",
          maxQuantity: 200,
        },
      ],
    },
  ],
  privateOps: {
    internalNotes: "Coordinación con voluntarios.\nPuesto 2 confirmado.",
    privateOpsContactEmail: "ops-privado@oak-demo.invalid",
    privateOpsPhone: "+34600000001",
    commercialNotes: "Patrocinador sintético pendiente.",
  },
};

describe("organizer-events domain helpers", () => {
  it("canonicalizes Madrid municipalities and rejects non-Madrid values", () => {
    expect(canonicalizeMadridMunicipality("san lorenzo de el escorial")).toBe(
      "San Lorenzo de El Escorial",
    );
    expect(canonicalizeMadridMunicipality("Alcala de Henares")).toBe("Alcalá de Henares");
    expect(canonicalizeMadridMunicipality("Ávila")).toBeNull();
    expect(canonicalizeMadridMunicipality("")).toBeNull();
  });

  it("validates single-line and multi-line control characters", () => {
    expect(hasSingleLineControlOrHtmlChars("Carrera Popular 10K")).toBe(false);
    expect(hasSingleLineControlOrHtmlChars("Carrera <script>")).toBe(true);
    expect(hasSingleLineControlOrHtmlChars("Carrera\n10K")).toBe(true);
    expect(hasSingleLineControlOrHtmlChars("Carrera\x7f10K")).toBe(true);

    expect(hasDisallowedMultilineControlChars("Línea 1\nLínea 2\r\n\tTab")).toBe(false);
    expect(hasDisallowedMultilineControlChars("Línea 1\x00NUL")).toBe(true);
    expect(hasDisallowedMultilineControlChars("Línea 1\x7fDEL")).toBe(true);
  });

  it("computes EUR integer totals safely within PostgreSQL int32 bounds", () => {
    expect(computePriceTierTotalCents(0, 0)).toBe(0);
    expect(computePriceTierTotalCents(2500, 180)).toBe(2680);
    expect(computePriceTierTotalCents(-1, 100)).toBeNull();
    expect(computePriceTierTotalCents(100, -1)).toBeNull();
    expect(computePriceTierTotalCents(10.5, 1)).toBeNull();
    expect(computePriceTierTotalCents(PG_INT32_MAX, 1)).toBeNull();
  });

  it("resolves publicContactEmail explicit override and org fallback (AMB-P502-01)", () => {
    expect(
      resolveEffectivePublicContactEmail("evento@oak-demo.invalid", "org@oak-demo.invalid"),
    ).toBe("evento@oak-demo.invalid");
    expect(resolveEffectivePublicContactEmail("   ", "org@oak-demo.invalid")).toBeNull();
    expect(resolveEffectivePublicContactEmail(undefined, "org@oak-demo.invalid")).toBe(
      "org@oak-demo.invalid",
    );
    expect(resolveEffectivePublicContactEmail(undefined, "invalid")).toBeNull();
    expect(resolveEffectivePublicContactEmail(undefined, null)).toBeNull();
  });

  it("validates plain objects, nullable text, and schedule windows", () => {
    expect(isPlainJsonObject({})).toBe(true);
    expect(isPlainJsonObject([])).toBe(false);
    expect(isPlainJsonObject(null)).toBe(false);

    expect(toNullableTrimmedText(null)).toBeNull();
    expect(toNullableTrimmedText(undefined)).toBeNull();
    expect(toNullableTrimmedText("   ")).toBeNull();
    expect(toNullableTrimmedText("Reglamento vigente")).toBe("Reglamento vigente");

    expect(validateEventScheduleWindow("2027-05-08T00:00:00Z", "2027-05-10T00:00:00Z")).toBe(true);
    expect(validateEventScheduleWindow("2027-05-10T00:00:00Z", "2027-05-10T00:00:00Z")).toBe(true);
    expect(validateEventScheduleWindow("2027-05-11T00:00:00Z", "2027-05-10T00:00:00Z")).toBe(false);
    expect(validateEventScheduleWindow("not-a-date", "2027-05-10T00:00:00Z")).toBe(false);
  });

  it("blocks PATCH status mutation (AMB-P502-03)", () => {
    expect(() => assertPatchPayloadDoesNotMutateStatus({ title: "OK" })).not.toThrow();
    expect(() => assertPatchPayloadDoesNotMutateStatus(["status"])).not.toThrow();
    for (const badPayload of [
      { status: "PUBLISHED" },
      { status: "DRAFT" },
      { status: null },
      { title: "Nuevo", status: "CANCELLED" },
    ]) {
      try {
        assertPatchPayloadDoesNotMutateStatus(badPayload);
        expect.unreachable("Should have thrown status mutation error");
      } catch (error) {
        expect(error).toBeInstanceOf(OrganizerOpsDomainError);
        const domainError = error as OrganizerOpsDomainError;
        expect(domainError.httpStatus).toBe(422);
        expect(domainError.code).toBe("EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND");
      }
    }
  });

  it("evaluates every publishChecklist requirement accurately", () => {
    const ready = evaluatePublishChecklist(
      {
        title: "Trail Completo",
        slug: "trail-completo-2027",
        municipality: "Buitrago del Lozoya",
        locationName: "Plaza Mayor",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento completo.",
        cancellationPolicySummary: "Política completa.",
        publicContactEmail: "contacto@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
                amountCents: 2500,
                managementFeeCents: 180,
                totalCents: 2680,
              },
            ],
          },
        ],
        media: [{ isDecorative: true, altText: "" }],
      },
      NOW,
    );
    expect(ready.isReadyToPublish).toBe(true);
    expect(ready.missingChecklistItems).toEqual([]);

    const readyWithoutOptionalAmounts = evaluatePublishChecklist(
      {
        title: "Trail Sin Importes Opcionales",
        slug: "trail-sin-importes-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento completo.",
        cancellationPolicySummary: "Política completa.",
        publicContactEmail: "contacto@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 50,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(readyWithoutOptionalAmounts.isReadyToPublish).toBe(true);

    const incomplete = evaluatePublishChecklist(
      {
        title: "A",
        slug: "INVALID SLUG",
        municipality: "Ávila",
        locationName: " ",
        startsAtUtc: "2026-12-01T08:00:00Z",
        registrationClosesAtUtc: "2026-12-05T08:00:00Z",
        regulationSummary: "   ",
        cancellationPolicySummary: null,
        publicContactEmail: "sin-arroba",
        modalities: [],
        media: [{ isDecorative: false, altText: "  " }],
      },
      NOW,
    );
    expect(incomplete.isReadyToPublish).toBe(false);
    expect(incomplete.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "title",
      "slug",
      "municipality",
      "location_name",
      "starts_at_future",
      "registration_window",
      "regulation_summary",
      "cancellation_policy_summary",
      "public_contact_email",
      "modalities_required",
      "price_tiers_required",
      "media_alt_text",
    ]);

    const badTierCurrency = evaluatePublishChecklist(
      {
        title: "Trail USD",
        slug: "trail-usd-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 0,
            priceTiers: [
              {
                currency: "USD",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(badTierCurrency.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "modalities_required",
      "price_tiers_required",
    ]);

    const closedRegistration = evaluatePublishChecklist(
      {
        title: "Trail Cierre Pasado",
        slug: "trail-cierre-pasado-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: NOW.toISOString(),
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(closedRegistration.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "registration_window",
    ]);

    const noActiveTier = evaluatePublishChecklist(
      {
        title: "Trail Sin Tarifa Activa",
        slug: "trail-sin-tarifa-activa-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-11-01T00:00:00Z",
                validUntilUtc: "2026-12-01T00:00:00Z",
              },
              {
                currency: "EUR",
                validFromUtc: "2027-01-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(noActiveTier.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "price_tiers_required",
    ]);

    const emptyTiers = evaluatePublishChecklist(
      {
        title: "Trail Sin Tarifas",
        slug: "trail-sin-tarifas-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [{ capacityLimit: 100, priceTiers: [] }],
        media: [],
      },
      NOW,
    );
    expect(emptyTiers.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "price_tiers_required",
    ]);

    const invalidAmounts = evaluatePublishChecklist(
      {
        title: "Trail Total Erroneo",
        slug: "trail-total-erroneo-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
                amountCents: 2000,
                managementFeeCents: 150,
                totalCents: 9999,
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(invalidAmounts.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "price_tiers_required",
    ]);

    const partialAmounts = evaluatePublishChecklist(
      {
        title: "Trail Importes Parciales",
        slug: "trail-importes-parciales-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
                amountCents: 2000,
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(partialAmounts.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "price_tiers_required",
    ]);

    const invalidTierTimestamps = evaluatePublishChecklist(
      {
        title: "Trail Fechas Invalidas",
        slug: "trail-fechas-invalidas-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "not-a-timestamp",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(invalidTierTimestamps.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "price_tiers_required",
    ]);

    const mixedEurAndUsd = evaluatePublishChecklist(
      {
        title: "Trail Mixto",
        slug: "trail-mixto-2027",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-05-10T08:00:00Z",
        registrationClosesAtUtc: "2027-05-08T08:00:00Z",
        regulationSummary: "Reglamento.",
        cancellationPolicySummary: "Política.",
        publicContactEmail: "ok@oak-demo.invalid",
        modalities: [
          {
            capacityLimit: 100,
            priceTiers: [
              {
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
              {
                currency: "USD",
                validFromUtc: "2027-01-01T00:00:00Z",
                validUntilUtc: "2027-05-08T08:00:00Z",
              },
            ],
          },
        ],
        media: [],
      },
      NOW,
    );
    expect(mixedEurAndUsd.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "price_tiers_required",
    ]);
  });

  it("projects OrganizerEventPreview with exactly 19 public keys and zero privateOps leak", () => {
    const baseInput = {
      id: "40000000-0000-4000-8000-000000000004",
      organizationId: "10000000-0000-4000-8000-000000000001",
      slug: "kilometro-vertical-barranca-navacerrada",
      title: "Kilómetro Vertical",
      discipline: "trail" as const,
      status: "DRAFT" as const,
      region: "Comunidad de Madrid" as const,
      municipality: "Navacerrada",
      locationName: "La Barranca",
      startsAtUtc: "2027-06-01T08:00:00Z",
      registrationClosesAtUtc: "2027-05-30T21:59:59Z",
      timezone: "Europe/Madrid" as const,
      regulationSummary: "Reglamento sintético",
      cancellationPolicySummary: "Cancelación sintética",
      publicContactEmail: "contacto@oak-demo.invalid",
      organization: {
        id: "10000000-0000-4000-8000-000000000001",
        slug: "club-senderos-del-lozoya",
        displayName: "Club Deportivo Senderos del Lozoya",
        municipality: "Buitrago del Lozoya",
      },
      modalities: [],
      media: [],
      privateOps: { internalNotes: "TOP_SECRET" },
      publishChecklist: { isReadyToPublish: false, missingChecklistItems: [] },
    };

    const draftPreview = buildEventPreviewFromProjection(baseInput);
    expect(Object.keys(draftPreview)).toHaveLength(19);
    expect(draftPreview.isDraftPreviewBanner).toBe(true);
    expect(draftPreview.interactiveCtaDisabledInPreview).toBe(true);
    expect("organizationId" in draftPreview).toBe(false);
    expect("privateOps" in draftPreview).toBe(false);
    expect("publishChecklist" in draftPreview).toBe(false);
    expect(() => OrganizerEventPreviewSchema.parse(draftPreview)).not.toThrow();

    const publishedPreview = buildEventPreviewFromProjection({
      ...baseInput,
      status: "PUBLISHED",
    });
    expect(publishedPreview.isDraftPreviewBanner).toBe(false);
    expect(publishedPreview.interactiveCtaDisabledInPreview).toBe(true);
  });

  it("collects changed field keys without leaking field values", () => {
    expect(collectPatchedFieldKeys({})).toEqual({
      hasPublicEventFields: false,
      hasModalitiesField: false,
      hasPrivateOpsFields: false,
      changedFieldKeys: [],
    });
    expect(
      collectPatchedFieldKeys({
        title: "Nuevo Título",
        modalities: [],
        privateOps: {
          internalNotes: "Secret note",
          privateOpsContactEmail: null,
        },
      }),
    ).toEqual({
      hasPublicEventFields: true,
      hasModalitiesField: true,
      hasPrivateOpsFields: true,
      changedFieldKeys: [
        "title",
        "modalities",
        "privateOps.internalNotes",
        "privateOps.privateOpsContactEmail",
      ],
    });
  });
});

describe("organizer-ops Zod contracts", () => {
  it("parses valid list query defaults and rejects pageSize > 50 or invalid values", () => {
    expect(ProEventListQuerySchema.parse({})).toEqual({
      pagina: 1,
      pageSize: 25,
    });
    expect(ProEventListQuerySchema.parse({ estado: "DRAFT", pagina: "2", pageSize: "50" })).toEqual(
      {
        estado: "DRAFT",
        pagina: 2,
        pageSize: 50,
      },
    );
    expect(ProEventListQuerySchema.safeParse({ pageSize: "51" }).success).toBe(false);
    expect(ProEventListQuerySchema.safeParse({ pagina: "0" }).success).toBe(false);
    expect(ProEventListQuerySchema.safeParse({ estado: "UNKNOWN" }).success).toBe(false);
    expect(ProEventListQuerySchema.safeParse({ extra: "1" }).success).toBe(false);
  });

  it("validates CreateEventDraftRequestSchema strictly", () => {
    expect(CreateEventDraftRequestSchema.safeParse(VALID_DRAFT_PAYLOAD).success).toBe(true);

    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        publicContactEmail: undefined,
      }).success,
    ).toBe(true);

    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        publicContactEmail: "invalid-email",
      }).success,
    ).toBe(false);

    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        registrationClosesAtUtc: "2027-05-12T00:00:00Z",
      }).success,
    ).toBe(false);

    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        extraField: true,
      }).success,
    ).toBe(false);

    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        modalities: [VALID_DRAFT_PAYLOAD.modalities[0], VALID_DRAFT_PAYLOAD.modalities[0]],
      }).success,
    ).toBe(false);

    const mod = VALID_DRAFT_PAYLOAD.modalities[0]!;
    const tier = mod.priceTiers[0]!;
    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        modalities: [
          {
            ...mod,
            priceTiers: [{ ...tier, amountCents: PG_INT32_MAX, managementFeeCents: 10 }],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        modalities: [
          {
            ...mod,
            priceTiers: [
              {
                ...tier,
                validFromUtc: "2027-05-10T00:00:00Z",
                validUntilUtc: "2027-05-01T00:00:00Z",
              },
            ],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        modalities: [
          {
            ...mod,
            priceTiers: [tier, tier],
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      CreateEventDraftRequestSchema.safeParse({
        ...VALID_DRAFT_PAYLOAD,
        modalities: [
          {
            ...mod,
            capacityLimit: 10,
            priceTiers: [{ ...tier, maxQuantity: 20 }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("validates UpdateEventDraftRequestSchema and EventPrivateOpsInputSchema", () => {
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        startsAtUtc: "2027-05-05T00:00:00Z",
        registrationClosesAtUtc: "2027-05-06T00:00:00Z",
      }).success,
    ).toBe(false);
    expect(
      UpdateEventDraftRequestSchema.safeParse({
        startsAtUtc: "2027-05-10T00:00:00Z",
        registrationClosesAtUtc: "2027-05-06T00:00:00Z",
      }).success,
    ).toBe(true);
    expect(UpdateEventDraftRequestSchema.safeParse({ status: "PUBLISHED" }).success).toBe(false);
    expect(EventPrivateOpsInputSchema.safeParse({ privateOpsPhone: "+34<script>" }).success).toBe(
      false,
    );
  });
});
