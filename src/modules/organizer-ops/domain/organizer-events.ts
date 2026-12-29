import {
  CURRENCY_EUR,
  EVENT_TIMEZONE,
  isPriceTierActiveAt,
  isStrictUtcTimestamp,
  isValidKebabSlug,
  REGION_MADRID,
  type Discipline,
  type EventStatus,
} from "@/modules/catalog/domain/catalog";
import type {
  EventMediaDto,
  PublicModalityDto,
  PublicOrganizationDto,
} from "@/shared/contracts/catalog";
import type { MissingChecklistItem } from "@/shared/contracts/http-errors";
import {
  formatMadridMunicipalityLabel,
  isValidMadridMunicipality,
  normalizeMadridMunicipality,
} from "@/shared/contracts/madrid-municipalities";
import { eventStatusMutationRequiresTransitionCommandError } from "./organizer-ops-errors";

export { CURRENCY_EUR, EVENT_TIMEZONE, REGION_MADRID };

export const PG_INT32_MAX = 2_147_483_647;
export const PRO_EVENTS_DEFAULT_PAGE = 1;
export const PRO_EVENTS_DEFAULT_PAGE_SIZE = 25;
export const PRO_EVENTS_MAX_PAGE_SIZE = 50;
export const PRO_EVENTS_MAX_PAGE = 1_000_000;

export function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasSingleLineControlOrHtmlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

export function hasDisallowedMultilineControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const isAllowedWhitespace = code === 0x09 || code === 0x0a || code === 0x0d;
    if (!isAllowedWhitespace && (code <= 0x1f || code === 0x7f)) {
      return true;
    }
  }
  return false;
}

export function canonicalizeMadridMunicipality(raw: string): string | null {
  const normalized = normalizeMadridMunicipality(raw);
  if (normalized === null) {
    return null;
  }
  return formatMadridMunicipalityLabel(normalized);
}

export function computePriceTierTotalCents(
  amountCents: number,
  managementFeeCents: number,
): number | null {
  if (
    !Number.isSafeInteger(amountCents) ||
    !Number.isSafeInteger(managementFeeCents) ||
    amountCents < 0 ||
    managementFeeCents < 0
  ) {
    return null;
  }
  const total = amountCents + managementFeeCents;
  if (!Number.isSafeInteger(total) || total > PG_INT32_MAX) {
    return null;
  }
  return total;
}

export function resolveEffectivePublicContactEmail(
  explicitEmail: string | undefined,
  organizationPublicContactEmail: string | null | undefined,
): string | null {
  if (explicitEmail !== undefined) {
    const trimmed = explicitEmail.trim();
    return trimmed.length > 3 && trimmed.includes("@") ? trimmed : null;
  }
  if (typeof organizationPublicContactEmail === "string") {
    const trimmed = organizationPublicContactEmail.trim();
    return trimmed.length > 3 && trimmed.includes("@") ? trimmed : null;
  }
  return null;
}

export function validateEventScheduleWindow(
  registrationClosesAtUtc: string,
  startsAtUtc: string,
): boolean {
  if (!isStrictUtcTimestamp(registrationClosesAtUtc) || !isStrictUtcTimestamp(startsAtUtc)) {
    return false;
  }
  return Date.parse(registrationClosesAtUtc) <= Date.parse(startsAtUtc);
}

export function assertPatchPayloadDoesNotMutateStatus(rawInput: unknown): void {
  if (isPlainJsonObject(rawInput) && Object.prototype.hasOwnProperty.call(rawInput, "status")) {
    throw eventStatusMutationRequiresTransitionCommandError();
  }
}

export function toNullableTrimmedText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value.trim().length > 0 ? value : null;
}

export interface PublishChecklistPriceTierInput {
  readonly currency: string;
  readonly validFromUtc: string;
  readonly validUntilUtc: string;
  readonly amountCents?: number;
  readonly managementFeeCents?: number;
  readonly totalCents?: number;
}

export interface PublishChecklistModalityInput {
  readonly capacityLimit: number;
  readonly priceTiers: readonly PublishChecklistPriceTierInput[];
}

function hasValidChecklistTierAmounts(tier: PublishChecklistPriceTierInput): boolean {
  const hasAnyAmount =
    tier.amountCents !== undefined ||
    tier.managementFeeCents !== undefined ||
    tier.totalCents !== undefined;
  if (!hasAnyAmount) {
    return true;
  }
  if (
    tier.amountCents === undefined ||
    tier.managementFeeCents === undefined ||
    tier.totalCents === undefined
  ) {
    return false;
  }
  const expectedTotal = computePriceTierTotalCents(tier.amountCents, tier.managementFeeCents);
  return expectedTotal !== null && expectedTotal === tier.totalCents;
}

export interface PublishChecklistMediaInput {
  readonly isDecorative: boolean;
  readonly altText: string;
}

export interface PublishChecklistEvaluationInput {
  readonly title: string;
  readonly slug: string;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly regulationSummary: string | null;
  readonly cancellationPolicySummary: string | null;
  readonly publicContactEmail: string | null;
  readonly modalities: readonly PublishChecklistModalityInput[];
  readonly media: readonly PublishChecklistMediaInput[];
}

export interface PublishChecklistResult {
  readonly isReadyToPublish: boolean;
  readonly missingChecklistItems: MissingChecklistItem[];
}

export function evaluatePublishChecklist(
  input: PublishChecklistEvaluationInput,
  referenceNowUtc: Date,
): PublishChecklistResult {
  const missing: MissingChecklistItem[] = [];

  if (input.title.trim().length < 3) {
    missing.push({
      itemKey: "title",
      section: "general",
      userMessageEs: "Añade un título descriptivo de al menos 3 caracteres.",
    });
  }

  if (!isValidKebabSlug(input.slug)) {
    missing.push({
      itemKey: "slug",
      section: "general",
      userMessageEs: "Define un identificador web (slug) válido en formato kebab-case.",
    });
  }

  if (!isValidMadridMunicipality(input.municipality)) {
    missing.push({
      itemKey: "municipality",
      section: "general",
      userMessageEs: "Selecciona un municipio válido de la Comunidad de Madrid.",
    });
  }

  if (input.locationName.trim().length < 2) {
    missing.push({
      itemKey: "location_name",
      section: "general",
      userMessageEs: "Indica el punto de salida o ubicación exacta del evento.",
    });
  }

  if (
    !isStrictUtcTimestamp(input.startsAtUtc) ||
    Date.parse(input.startsAtUtc) <= referenceNowUtc.getTime()
  ) {
    missing.push({
      itemKey: "starts_at_future",
      section: "fechas",
      userMessageEs: "La fecha de inicio del evento debe estar en el futuro.",
    });
  }

  if (
    !validateEventScheduleWindow(input.registrationClosesAtUtc, input.startsAtUtc) ||
    Date.parse(input.registrationClosesAtUtc) <= referenceNowUtc.getTime()
  ) {
    missing.push({
      itemKey: "registration_window",
      section: "fechas",
      userMessageEs:
        "El cierre de inscripciones debe estar en el futuro y ser anterior o igual al inicio del evento.",
    });
  }

  if (!input.regulationSummary || input.regulationSummary.trim().length === 0) {
    missing.push({
      itemKey: "regulation_summary",
      section: "reglamento",
      userMessageEs: "Añade un resumen del reglamento de la prueba.",
    });
  }

  if (!input.cancellationPolicySummary || input.cancellationPolicySummary.trim().length === 0) {
    missing.push({
      itemKey: "cancellation_policy_summary",
      section: "reglamento",
      userMessageEs: "Añade la política de cancelación y devoluciones del evento.",
    });
  }

  if (
    !input.publicContactEmail ||
    input.publicContactEmail.trim().length <= 3 ||
    !input.publicContactEmail.includes("@")
  ) {
    missing.push({
      itemKey: "public_contact_email",
      section: "contacto",
      userMessageEs: "Indica un correo electrónico de contacto público válido.",
    });
  }

  if (
    input.modalities.length === 0 ||
    input.modalities.some((modality) => modality.capacityLimit < 1)
  ) {
    missing.push({
      itemKey: "modalities_required",
      section: "modalidades",
      userMessageEs: "Configura al menos una modalidad con cupo disponible.",
    });
  }

  if (
    input.modalities.length === 0 ||
    input.modalities.some((modality) => {
      if (modality.priceTiers.length === 0) {
        return true;
      }
      const hasAllEurAndValidAmounts = modality.priceTiers.every(
        (tier) => tier.currency === CURRENCY_EUR && hasValidChecklistTierAmounts(tier),
      );
      if (!hasAllEurAndValidAmounts) {
        return true;
      }
      return !modality.priceTiers.some(
        (tier) =>
          isStrictUtcTimestamp(tier.validFromUtc) &&
          isStrictUtcTimestamp(tier.validUntilUtc) &&
          isPriceTierActiveAt(tier, referenceNowUtc),
      );
    })
  ) {
    missing.push({
      itemKey: "price_tiers_required",
      section: "tarifas",
      userMessageEs:
        "Asigna al menos una tarifa vigente en EUR con importes válidos a cada modalidad.",
    });
  }

  if (input.media.some((item) => !item.isDecorative && item.altText.trim().length === 0)) {
    missing.push({
      itemKey: "media_alt_text",
      section: "medios",
      userMessageEs: "Añade texto alternativo accesible en todas las imágenes no decorativas.",
    });
  }

  return {
    isReadyToPublish: missing.length === 0,
    missingChecklistItems: missing,
  };
}

export interface OrganizerEventPreviewProjectionInput {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: Discipline;
  readonly status: EventStatus;
  readonly region: typeof REGION_MADRID;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly timezone: typeof EVENT_TIMEZONE;
  readonly regulationSummary: string | null;
  readonly cancellationPolicySummary: string | null;
  readonly publicContactEmail: string | null;
  readonly organization: PublicOrganizationDto;
  readonly modalities: readonly PublicModalityDto[];
  readonly media: readonly EventMediaDto[];
}

export function buildEventPreviewFromProjection(input: OrganizerEventPreviewProjectionInput): {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: Discipline;
  readonly status: EventStatus;
  readonly region: typeof REGION_MADRID;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly timezone: typeof EVENT_TIMEZONE;
  readonly regulationSummary: string | null;
  readonly cancellationPolicySummary: string | null;
  readonly publicContactEmail: string | null;
  readonly organization: PublicOrganizationDto;
  readonly modalities: PublicModalityDto[];
  readonly media: EventMediaDto[];
  readonly isDraftPreviewBanner: boolean;
  readonly interactiveCtaDisabledInPreview: true;
} {
  return {
    id: input.id,
    slug: input.slug,
    title: input.title,
    discipline: input.discipline,
    status: input.status,
    region: REGION_MADRID,
    municipality: input.municipality,
    locationName: input.locationName,
    startsAtUtc: input.startsAtUtc,
    registrationClosesAtUtc: input.registrationClosesAtUtc,
    timezone: EVENT_TIMEZONE,
    regulationSummary: input.regulationSummary,
    cancellationPolicySummary: input.cancellationPolicySummary,
    publicContactEmail: input.publicContactEmail,
    organization: {
      id: input.organization.id,
      slug: input.organization.slug,
      displayName: input.organization.displayName,
      municipality: input.organization.municipality,
    },
    modalities: [...input.modalities],
    media: [...input.media],
    isDraftPreviewBanner: input.status === "DRAFT",
    interactiveCtaDisabledInPreview: true,
  };
}

export interface EventEditableFieldPatchFlags {
  readonly title?: string;
  readonly discipline?: Discipline;
  readonly municipality?: string;
  readonly locationName?: string;
  readonly startsAtUtc?: string;
  readonly registrationClosesAtUtc?: string;
  readonly regulationSummary?: string;
  readonly cancellationPolicySummary?: string;
  readonly publicContactEmail?: string;
  readonly modalities?: readonly unknown[];
  readonly privateOps?: {
    readonly internalNotes?: string | null;
    readonly privateOpsContactEmail?: string | null;
    readonly privateOpsPhone?: string | null;
    readonly commercialNotes?: string | null;
  };
}

export function collectPatchedFieldKeys(patch: EventEditableFieldPatchFlags): {
  readonly hasPublicEventFields: boolean;
  readonly hasModalitiesField: boolean;
  readonly hasPrivateOpsFields: boolean;
  readonly changedFieldKeys: string[];
} {
  const keys: string[] = [];
  let hasPublicEventFields = false;
  let hasModalitiesField = false;
  let hasPrivateOpsFields = false;

  const publicEntries: readonly (readonly [string, unknown])[] = [
    ["title", patch.title],
    ["discipline", patch.discipline],
    ["municipality", patch.municipality],
    ["locationName", patch.locationName],
    ["startsAtUtc", patch.startsAtUtc],
    ["registrationClosesAtUtc", patch.registrationClosesAtUtc],
    ["regulationSummary", patch.regulationSummary],
    ["cancellationPolicySummary", patch.cancellationPolicySummary],
    ["publicContactEmail", patch.publicContactEmail],
  ];

  for (const [key, value] of publicEntries) {
    if (value !== undefined) {
      hasPublicEventFields = true;
      keys.push(key);
    }
  }

  if (patch.modalities !== undefined) {
    hasModalitiesField = true;
    keys.push("modalities");
  }

  if (patch.privateOps !== undefined) {
    const privateEntries: readonly (readonly [string, unknown])[] = [
      ["privateOps.internalNotes", patch.privateOps.internalNotes],
      ["privateOps.privateOpsContactEmail", patch.privateOps.privateOpsContactEmail],
      ["privateOps.privateOpsPhone", patch.privateOps.privateOpsPhone],
      ["privateOps.commercialNotes", patch.privateOps.commercialNotes],
    ];
    for (const [key, value] of privateEntries) {
      if (value !== undefined) {
        hasPrivateOpsFields = true;
        keys.push(key);
      }
    }
  }

  return {
    hasPublicEventFields,
    hasModalitiesField,
    hasPrivateOpsFields,
    changedFieldKeys: keys,
  };
}
