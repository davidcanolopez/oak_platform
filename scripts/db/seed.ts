import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  assertNoBannedMockData,
  REQUIRED_EMAIL_SUFFIX,
  validateSyntheticDataset,
  type SyntheticDataset,
} from "../../data/fixtures/schema";
import { parseEnv, type OakEnv, type RawEnvInput } from "../../src/shared/env";
import {
  closeAdminDbExecutor,
  withSystemBypassTx,
} from "../../src/shared/infrastructure/db/admin-client";
import type { DbExecutor, DbTransaction } from "../../src/shared/infrastructure/db/pool";
import { EXPECTED_BUSINESS_TABLES, resolveInsideRepo } from "./with-ephemeral-pg";

export const DEFAULT_SEED_DATASET_PATH = "data/fixtures/oak-seed.v1.json";
export const SEED_CORRELATION_ID = "a1000000-0000-4000-8000-000000000001";

export type BusinessTableName = (typeof EXPECTED_BUSINESS_TABLES)[number];

export interface SeedFinancialTotals {
  readonly registrationsTotalCents: number;
  readonly paymentsAmountCents: number;
  readonly priceTiersTotalCents: number;
}

export interface DatabaseSeedSnapshot {
  readonly tableCounts: Record<BusinessTableName, number>;
  readonly totals: SeedFinancialTotals;
}

export interface SeedExecutionResult {
  readonly datasetId: string;
  readonly schemaVersion: string;
  readonly envTarget: OakEnv["APP_ENV"];
  readonly snapshot: DatabaseSeedSnapshot;
}

interface DerivedEventPrivateOpsRow {
  readonly eventId: string;
  readonly organizationId: string;
  readonly internalNotes: string;
  readonly privateOpsContactEmail: string;
  readonly commercialNotes: string;
}

interface DerivedEventMediaRow {
  readonly id: string;
  readonly eventId: string;
  readonly sortOrder: number;
  readonly storagePath: string;
  readonly mimeType: "image/webp";
  readonly sizeBytes: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly altText: string;
  readonly rightsOwner: string;
  readonly provenanceNote: string;
}

interface DerivedConsentRecordRow {
  readonly id: string;
  readonly userId: string;
  readonly registrationId: string | null;
  readonly purpose: "ACCOUNT_PRIVACY_POLICY" | "EVENT_REGULATION_ACCEPTANCE";
  readonly consentVersion: string;
  readonly granted: boolean;
  readonly actedAtUtc: string;
  readonly actorId: string;
  readonly evidenceContext: string;
}

interface DerivedPaymentWebhookEventRow {
  readonly id: string;
  readonly provider: "stripe";
  readonly providerEventId: string;
  readonly eventType: string;
  readonly processingStatus: "PROCESSED";
  readonly paymentId: string;
  readonly sanitizedSummary: {
    readonly synthetic: true;
    readonly datasetId: string;
    readonly paymentStatus: string;
    readonly amountCents: number;
    readonly currency: string;
  };
  readonly receivedAtUtc: string;
  readonly processedAtUtc: string;
}

interface DerivedCommunicationLogRow {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly registrationId: string;
  readonly eventId: string;
  readonly recipientUserId: string;
  readonly communicationType: "REGISTRATION_CONFIRMATION";
  readonly provider: "resend_sandbox";
  readonly providerMessageId: string;
  readonly status: "SENT";
  readonly templateVersion: string;
  readonly createdAtUtc: string;
  readonly sentAtUtc: string;
}

interface DerivedAuditLogRow {
  readonly id: string;
  readonly createdAtUtc: string;
  readonly correlationId: string;
  readonly actorId: string | null;
  readonly actorRole: "ATHLETE" | "ORG_OWNER" | "ADMIN" | "SYSTEM_WEBHOOK";
  readonly organizationId: string | null;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly reason: string | null;
  readonly metadataSafe: {
    readonly synthetic: true;
    readonly datasetId: string;
    readonly source: string;
  };
}

interface DerivedSeedRecords {
  readonly eventPrivateOps: readonly DerivedEventPrivateOpsRow[];
  readonly eventMedia: readonly DerivedEventMediaRow[];
  readonly consentRecords: readonly DerivedConsentRecordRow[];
  readonly paymentWebhookEvents: readonly DerivedPaymentWebhookEventRow[];
  readonly communicationLogs: readonly DerivedCommunicationLogRow[];
  readonly auditLogs: readonly DerivedAuditLogRow[];
}

const TABLE_COUNT_QUERIES: ReadonlyArray<readonly [BusinessTableName, string]> = [
  ["users", "SELECT COUNT(*)::int AS count FROM public.users"],
  ["athlete_profiles", "SELECT COUNT(*)::int AS count FROM public.athlete_profiles"],
  ["consent_records", "SELECT COUNT(*)::int AS count FROM public.consent_records"],
  ["organizations", "SELECT COUNT(*)::int AS count FROM public.organizations"],
  [
    "organization_memberships",
    "SELECT COUNT(*)::int AS count FROM public.organization_memberships",
  ],
  ["events", "SELECT COUNT(*)::int AS count FROM public.events"],
  ["event_private_ops", "SELECT COUNT(*)::int AS count FROM public.event_private_ops"],
  ["event_modalities", "SELECT COUNT(*)::int AS count FROM public.event_modalities"],
  ["price_tiers", "SELECT COUNT(*)::int AS count FROM public.price_tiers"],
  ["event_media", "SELECT COUNT(*)::int AS count FROM public.event_media"],
  ["favourites", "SELECT COUNT(*)::int AS count FROM public.favourites"],
  ["registrations", "SELECT COUNT(*)::int AS count FROM public.registrations"],
  [
    "registration_participants",
    "SELECT COUNT(*)::int AS count FROM public.registration_participants",
  ],
  ["payments", "SELECT COUNT(*)::int AS count FROM public.payments"],
  ["payment_webhook_events", "SELECT COUNT(*)::int AS count FROM public.payment_webhook_events"],
  ["communication_logs", "SELECT COUNT(*)::int AS count FROM public.communication_logs"],
  ["audit_logs", "SELECT COUNT(*)::int AS count FROM public.audit_logs"],
];

function deterministicUuid(seedKey: string): string {
  const hex = crypto.createHash("sha256").update(seedKey, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function addMinutesUtc(isoTimestamp: string, minutes: number): string {
  const baseMs = Date.parse(isoTimestamp);
  if (Number.isNaN(baseMs)) {
    throw new Error(`Invalid UTC timestamp: ${isoTimestamp}`);
  }
  return new Date(baseMs + minutes * 60_000).toISOString();
}

function assertReservedInvalidEmail(email: string, label: string): void {
  if (!email.toLowerCase().endsWith(REQUIRED_EMAIL_SUFFIX)) {
    throw new Error(`Non-reserved email detected in ${label}; expected ${REQUIRED_EMAIL_SUFFIX}.`);
  }
}

/** Fail-closed environment guard blocking production and disabled demo seed flags. */
export function assertSeedEnvironmentAllowed(rawEnv: RawEnvInput = process.env): OakEnv {
  const env = parseEnv(rawEnv);

  if (env.APP_ENV === "production") {
    throw new Error(
      "FATAL: Synthetic demo seed aborted (fail-closed): APP_ENV=production is strictly forbidden.",
    );
  }

  if (env.OAK_ALLOW_DEMO_SEED !== "true") {
    throw new Error(
      "FATAL: Synthetic demo seed aborted (fail-closed): OAK_ALLOW_DEMO_SEED must equal 'true'.",
    );
  }

  return env;
}

/** Reads, sanitizes and validates the versioned synthetic seed fixture against schema invariants. */
export function loadAndValidateSeedDataset(
  datasetPath: string = DEFAULT_SEED_DATASET_PATH,
): SyntheticDataset {
  const resolvedPath = resolveInsideRepo(datasetPath);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Seed dataset file not found: ${datasetPath}`);
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
  const rawJson = JSON.parse(fs.readFileSync(resolvedPath, "utf8")) as unknown;
  assertNoBannedMockData(rawJson);
  const dataset = validateSyntheticDataset(rawJson);

  assertSeedDatasetConsistency(dataset);
  return dataset;
}

function assertSeedDatasetConsistency(dataset: SyntheticDataset): void {
  if (
    !dataset.safetyGuard.requiresAllowDemoSeed ||
    !dataset.safetyGuard.forbiddenInProduction ||
    dataset.safetyGuard.containsRealPii ||
    dataset.safetyGuard.allowedEmailSuffix !== REQUIRED_EMAIL_SUFFIX
  ) {
    throw new Error("Seed safetyGuard contract does not satisfy fail-closed synthetic policy.");
  }

  for (const org of dataset.organizations) {
    assertReservedInvalidEmail(org.publicContactEmail, `organization(${org.slug})`);
  }
  for (const account of dataset.demoAccounts) {
    assertReservedInvalidEmail(account.email, `demoAccount(${account.accountKey})`);
  }
  for (const membership of dataset.memberships) {
    if (membership.invitedEmail !== null) {
      assertReservedInvalidEmail(membership.invitedEmail, `membership(${membership.id})`);
    }
  }
  for (const event of dataset.events) {
    assertReservedInvalidEmail(event.publicContactEmail, `event(${event.slug})`);
  }
  for (const reg of dataset.registrations) {
    assertReservedInvalidEmail(reg.participant.email, `registration(${reg.id}).participant`);
    if (reg.participant.documentNumber !== null) {
      throw new Error(`Participant ${reg.participant.id} must enforce documentNumber=null.`);
    }
  }

  const activeRegistrationsByModality = new Map<string, number>();
  for (const reg of dataset.registrations) {
    if (reg.status === "CONFIRMED" || reg.status === "PENDING_PAYMENT") {
      const current = activeRegistrationsByModality.get(reg.eventModalityId) ?? 0;
      activeRegistrationsByModality.set(reg.eventModalityId, current + 1);
    }
  }

  for (const event of dataset.events) {
    for (const modality of event.modalities) {
      const activeCount = activeRegistrationsByModality.get(modality.id) ?? 0;
      if (modality.reservedCount < activeCount) {
        throw new Error(
          `Modality ${modality.id} reservedCount (${String(modality.reservedCount)}) cannot be lower than active/confirmed registrations (${String(activeCount)}).`,
        );
      }
      if (modality.reservedCount > modality.capacityLimit) {
        throw new Error(
          `Modality ${modality.id} reservedCount (${String(modality.reservedCount)}) exceeds capacityLimit (${String(modality.capacityLimit)}).`,
        );
      }
      if (modality.capacityLimit - modality.reservedCount !== modality.remainingSpots) {
        throw new Error(`Modality ${modality.id} remainingSpots mismatch.`);
      }
    }
  }
}

function buildDerivedSeedRecords(dataset: SyntheticDataset): DerivedSeedRecords {
  const orgNameById = new Map<string, string>(
    dataset.organizations.map((org) => [org.id, org.displayName]),
  );

  const eventPrivateOps: DerivedEventPrivateOpsRow[] = dataset.events.map((ev) => {
    const contactEmail = `ops-${ev.slug}@oak-demo.invalid`;
    assertReservedInvalidEmail(contactEmail, `eventPrivateOps(${ev.slug})`);
    return {
      eventId: ev.id,
      organizationId: ev.organizationId,
      internalNotes: `Operativa interna sintética para ${ev.title} (${ev.municipality}).`,
      privateOpsContactEmail: contactEmail,
      commercialNotes: `Control sintético de cupos y tramos EUR (${ev.status}).`,
    };
  });

  const eventMedia: DerivedEventMediaRow[] = dataset.events.map((ev) => ({
    id: deterministicUuid(`${dataset.datasetId}:event-media:${ev.id}`),
    eventId: ev.id,
    sortOrder: 0,
    storagePath: `events/${ev.slug}/cover-01.webp`,
    mimeType: "image/webp",
    sizeBytes: 28400,
    widthPx: 1200,
    heightPx: 800,
    altText: `Vista sintética del recorrido de ${ev.title} en ${ev.municipality}`,
    rightsOwner: orgNameById.get(ev.organizationId) ?? "Organización Sintética OAK",
    provenanceNote: "Recurso multimedia sintético sin metadatos EXIF (oak-seed.v1).",
  }));

  const accountConsents: DerivedConsentRecordRow[] = dataset.demoAccounts
    .filter((account) => account.consentVersion !== null)
    .map((account) => ({
      id: deterministicUuid(`${dataset.datasetId}:consent-account:${account.id}`),
      userId: account.id,
      registrationId: null,
      purpose: "ACCOUNT_PRIVACY_POLICY",
      consentVersion: account.consentVersion ?? "v1.0-synthetic",
      granted: true,
      actedAtUtc: dataset.generatedAtUtc,
      actorId: account.id,
      evidenceContext: `seed:${dataset.datasetId}:account:${account.kind}`,
    }));

  const registrationConsents: DerivedConsentRecordRow[] = dataset.registrations.map((reg) => ({
    id: deterministicUuid(`${dataset.datasetId}:consent-registration:${reg.id}`),
    userId: reg.userId,
    registrationId: reg.id,
    purpose: "EVENT_REGULATION_ACCEPTANCE",
    consentVersion: "v1.0-synthetic",
    granted: true,
    actedAtUtc: reg.createdAtUtc,
    actorId: reg.userId,
    evidenceContext: `seed:${dataset.datasetId}:registration:${reg.registrationCode}`,
  }));

  const paymentWebhookEvents: DerivedPaymentWebhookEventRow[] = dataset.payments
    .filter(
      (payment) =>
        payment.status === "SUCCEEDED" ||
        payment.status === "REFUNDED" ||
        payment.status === "FAILED",
    )
    .map((payment) => {
      const eventType =
        payment.status === "SUCCEEDED"
          ? "checkout.session.completed"
          : payment.status === "REFUNDED"
            ? "charge.refunded"
            : "payment_intent.payment_failed";
      const processedAtUtc =
        payment.refundedAtUtc ?? payment.succeededAtUtc ?? payment.createdAtUtc;

      return {
        id: deterministicUuid(`${dataset.datasetId}:payment-webhook:${payment.id}`),
        provider: "stripe",
        providerEventId: `evt_oak_demo_${payment.id.slice(-4)}`,
        eventType,
        processingStatus: "PROCESSED",
        paymentId: payment.id,
        sanitizedSummary: {
          synthetic: true,
          datasetId: dataset.datasetId,
          paymentStatus: payment.status,
          amountCents: payment.amountCents,
          currency: payment.currency,
        },
        receivedAtUtc: processedAtUtc,
        processedAtUtc,
      };
    });

  const communicationLogs: DerivedCommunicationLogRow[] = dataset.registrations
    .filter((reg) => reg.status === "CONFIRMED")
    .map((reg) => {
      const sentAtUtc = reg.confirmedAtUtc ?? reg.updatedAtUtc;
      return {
        id: deterministicUuid(`${dataset.datasetId}:comm-confirm:${reg.id}`),
        idempotencyKey: `comm:confirm:${reg.id}:v1`,
        registrationId: reg.id,
        eventId: reg.eventId,
        recipientUserId: reg.userId,
        communicationType: "REGISTRATION_CONFIRMATION",
        provider: "resend_sandbox",
        providerMessageId: `msg-oak-demo-${reg.id.slice(-4)}`,
        status: "SENT",
        templateVersion: "v1.0-synthetic",
        createdAtUtc: sentAtUtc,
        sentAtUtc,
      };
    });

  const auditLogs = buildDerivedAuditLogs(dataset);
  const derived: DerivedSeedRecords = {
    eventPrivateOps,
    eventMedia,
    consentRecords: [...accountConsents, ...registrationConsents],
    paymentWebhookEvents,
    communicationLogs,
    auditLogs,
  };

  assertNoBannedMockData(derived);
  return derived;
}

function buildDerivedAuditLogs(dataset: SyntheticDataset): readonly DerivedAuditLogRow[] {
  const org1Owner = dataset.demoAccounts.find((acc) => acc.accountKey === "organizer-org1-active");
  const org2Owner = dataset.demoAccounts.find((acc) => acc.accountKey === "organizer-org2-active");
  const historyAthlete = dataset.demoAccounts.find((acc) => acc.kind === "athlete-history");
  const adminAccount = dataset.demoAccounts.find((acc) => acc.kind === "admin");
  const org1Id = dataset.organizations.at(0)?.id ?? null;
  const org2Id = dataset.organizations.at(1)?.id ?? null;
  const org1PublishedEvent = dataset.events.find(
    (ev) => ev.organizationId === org1Id && ev.status === "PUBLISHED",
  );
  const org2PublishedEvent = dataset.events.find(
    (ev) => ev.organizationId === org2Id && ev.status === "PUBLISHED",
  );
  const paidConfirmedReg = dataset.registrations.find(
    (reg) => reg.status === "CONFIRMED" && reg.totalCents > 0,
  );
  const freeConfirmedReg = dataset.registrations.find(
    (reg) => reg.status === "CONFIRMED" && reg.totalCents === 0,
  );
  const pendingReg = dataset.registrations.find((reg) => reg.status === "PENDING_PAYMENT");

  if (
    !org1Owner ||
    !org2Owner ||
    !historyAthlete ||
    !adminAccount ||
    !org1Id ||
    !org2Id ||
    !org1PublishedEvent ||
    !org2PublishedEvent ||
    !paidConfirmedReg ||
    !freeConfirmedReg ||
    !pendingReg
  ) {
    throw new Error("Missing anchor entities in oak-seed dataset for deterministic audit logs.");
  }

  return [
    {
      id: deterministicUuid(`${dataset.datasetId}:audit:org1-event-published`),
      createdAtUtc: dataset.generatedAtUtc,
      correlationId: deterministicUuid(`${dataset.datasetId}:corr:org1-event-published`),
      actorId: org1Owner.id,
      actorRole: "ORG_OWNER",
      organizationId: org1Id,
      action: "EVENT_PUBLISHED",
      resourceType: "event",
      resourceId: org1PublishedEvent.id,
      reason: null,
      metadataSafe: {
        synthetic: true,
        datasetId: dataset.datasetId,
        source: "seed",
      },
    },
    {
      id: deterministicUuid(`${dataset.datasetId}:audit:org2-event-published`),
      createdAtUtc: dataset.generatedAtUtc,
      correlationId: deterministicUuid(`${dataset.datasetId}:corr:org2-event-published`),
      actorId: org2Owner.id,
      actorRole: "ORG_OWNER",
      organizationId: org2Id,
      action: "EVENT_PUBLISHED",
      resourceType: "event",
      resourceId: org2PublishedEvent.id,
      reason: null,
      metadataSafe: {
        synthetic: true,
        datasetId: dataset.datasetId,
        source: "seed",
      },
    },
    {
      id: deterministicUuid(`${dataset.datasetId}:audit:webhook-payment-confirmed`),
      createdAtUtc: paidConfirmedReg.confirmedAtUtc ?? paidConfirmedReg.updatedAtUtc,
      correlationId: deterministicUuid(`${dataset.datasetId}:corr:webhook-payment-confirmed`),
      actorId: null,
      actorRole: "SYSTEM_WEBHOOK",
      organizationId: org1Id,
      action: "REGISTRATION_PAYMENT_CONFIRMED",
      resourceType: "registration",
      resourceId: paidConfirmedReg.id,
      reason: null,
      metadataSafe: {
        synthetic: true,
        datasetId: dataset.datasetId,
        source: "seed-webhook",
      },
    },
    {
      id: deterministicUuid(`${dataset.datasetId}:audit:athlete-free-confirmed`),
      createdAtUtc: freeConfirmedReg.confirmedAtUtc ?? freeConfirmedReg.updatedAtUtc,
      correlationId: deterministicUuid(`${dataset.datasetId}:corr:athlete-free-confirmed`),
      actorId: historyAthlete.id,
      actorRole: "ATHLETE",
      organizationId: org2Id,
      action: "FREE_REGISTRATION_CONFIRMED",
      resourceType: "registration",
      resourceId: freeConfirmedReg.id,
      reason: null,
      metadataSafe: {
        synthetic: true,
        datasetId: dataset.datasetId,
        source: "seed-athlete",
      },
    },
    {
      id: deterministicUuid(`${dataset.datasetId}:audit:admin-support-lookup`),
      createdAtUtc: pendingReg.updatedAtUtc,
      correlationId: deterministicUuid(`${dataset.datasetId}:corr:admin-support-lookup`),
      actorId: adminAccount.id,
      actorRole: "ADMIN",
      organizationId: null,
      action: "ADMIN_SUPPORT_INSPECT",
      resourceType: "registration",
      resourceId: pendingReg.id,
      reason: "Verificacion sintetica de soporte en entorno demo sin PII real",
      metadataSafe: {
        synthetic: true,
        datasetId: dataset.datasetId,
        source: "seed-admin",
      },
    },
  ];
}

async function upsertOrganizationsAndAccounts(
  tx: DbTransaction,
  dataset: SyntheticDataset,
): Promise<void> {
  const timestamp = dataset.generatedAtUtc;

  for (const org of dataset.organizations) {
    await tx.query(
      `INSERT INTO public.organizations (
         id, slug, display_name, region, municipality, public_description,
         public_contact_email, status, created_at_utc, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
       ON CONFLICT (id) DO UPDATE SET
         slug = EXCLUDED.slug,
         display_name = EXCLUDED.display_name,
         region = EXCLUDED.region,
         municipality = EXCLUDED.municipality,
         public_description = EXCLUDED.public_description,
         public_contact_email = EXCLUDED.public_contact_email,
         status = EXCLUDED.status,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        org.id,
        org.slug,
        org.displayName,
        org.region,
        org.municipality,
        org.publicDescription,
        org.publicContactEmail,
        org.status,
        timestamp,
      ],
    );
  }

  for (const account of dataset.demoAccounts) {
    const emailVerifiedAtUtc = account.consentVersion !== null ? timestamp : null;
    await tx.query(
      `INSERT INTO public.users (
         id, email, platform_role, mfa_enabled, email_verified_at_utc,
         last_auth_at_utc, deleted_at_utc, created_at_utc, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, NULL, NULL, $6, $6)
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email,
         platform_role = EXCLUDED.platform_role,
         mfa_enabled = EXCLUDED.mfa_enabled,
         email_verified_at_utc = EXCLUDED.email_verified_at_utc,
         deleted_at_utc = NULL,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        account.id,
        account.email,
        account.platformRole,
        account.mfaRequired,
        emailVerifiedAtUtc,
        timestamp,
      ],
    );

    if (account.athleteProfile !== null) {
      await tx.query(
        `INSERT INTO public.athlete_profiles (
           user_id, full_name, birth_date, phone, municipality,
           emergency_contact_name, emergency_contact_phone, preferred_disciplines,
           preferred_level, document_type, document_number, created_at_utc, updated_at_utc
         )
         VALUES ($1, $2, NULL, NULL, $3, NULL, NULL, $4::text[], $5, NULL, NULL, $6, $6)
         ON CONFLICT (user_id) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           birth_date = NULL,
           phone = NULL,
           municipality = EXCLUDED.municipality,
           emergency_contact_name = NULL,
           emergency_contact_phone = NULL,
           preferred_disciplines = EXCLUDED.preferred_disciplines,
           preferred_level = EXCLUDED.preferred_level,
           document_type = NULL,
           document_number = NULL,
           updated_at_utc = EXCLUDED.updated_at_utc`,
        [
          account.id,
          account.athleteProfile.fullName,
          account.athleteProfile.municipality,
          account.athleteProfile.preferredDisciplines,
          account.athleteProfile.preferredLevel,
          timestamp,
        ],
      );
    }
  }

  for (const membership of dataset.memberships) {
    await tx.query(
      `INSERT INTO public.organization_memberships (
         id, organization_id, user_id, org_role, status, invited_email,
         invitation_token_hash, invitation_expires_at_utc, accepted_at_utc,
         revoked_at_utc, created_at_utc, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
       ON CONFLICT (id) DO UPDATE SET
         organization_id = EXCLUDED.organization_id,
         user_id = EXCLUDED.user_id,
         org_role = EXCLUDED.org_role,
         status = EXCLUDED.status,
         invited_email = EXCLUDED.invited_email,
         invitation_token_hash = EXCLUDED.invitation_token_hash,
         invitation_expires_at_utc = EXCLUDED.invitation_expires_at_utc,
         accepted_at_utc = EXCLUDED.accepted_at_utc,
         revoked_at_utc = EXCLUDED.revoked_at_utc,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        membership.id,
        membership.organizationId,
        membership.userId,
        membership.orgRole,
        membership.status,
        membership.invitedEmail,
        membership.invitationTokenHash,
        membership.invitationExpiresAtUtc,
        membership.acceptedAtUtc,
        membership.revokedAtUtc,
        timestamp,
      ],
    );
  }
}

function resolveDeterministicPublishedAtUtc(
  event: SyntheticDataset["events"][number],
  fallbackTimestamp: string,
): string | null {
  if (event.status === "DRAFT") {
    return null;
  }
  let earliestMs = Number.POSITIVE_INFINITY;
  let earliestIso: string | null = null;
  for (const modality of event.modalities) {
    for (const tier of modality.priceTiers) {
      const parsedMs = Date.parse(tier.validFromUtc);
      if (!Number.isNaN(parsedMs) && parsedMs < earliestMs) {
        earliestMs = parsedMs;
        earliestIso = tier.validFromUtc;
      }
    }
  }
  return earliestIso ?? fallbackTimestamp;
}

async function upsertEventsAndCatalog(
  tx: DbTransaction,
  dataset: SyntheticDataset,
  derived: DerivedSeedRecords,
): Promise<void> {
  const timestamp = dataset.generatedAtUtc;

  for (const event of dataset.events) {
    const publishedAtUtc = resolveDeterministicPublishedAtUtc(event, timestamp);
    await tx.query(
      `INSERT INTO public.events (
         id, organization_id, slug, title, discipline, status, region, municipality,
         location_name, starts_at_utc, registration_closes_at_utc, timezone,
         regulation_summary, cancellation_policy_summary, public_contact_email,
         published_at_utc, created_at_utc, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $17)
       ON CONFLICT (id) DO UPDATE SET
         organization_id = EXCLUDED.organization_id,
         slug = EXCLUDED.slug,
         title = EXCLUDED.title,
         discipline = EXCLUDED.discipline,
         status = EXCLUDED.status,
         region = EXCLUDED.region,
         municipality = EXCLUDED.municipality,
         location_name = EXCLUDED.location_name,
         starts_at_utc = EXCLUDED.starts_at_utc,
         registration_closes_at_utc = EXCLUDED.registration_closes_at_utc,
         timezone = EXCLUDED.timezone,
         regulation_summary = EXCLUDED.regulation_summary,
         cancellation_policy_summary = EXCLUDED.cancellation_policy_summary,
         public_contact_email = EXCLUDED.public_contact_email,
         published_at_utc = EXCLUDED.published_at_utc,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        event.id,
        event.organizationId,
        event.slug,
        event.title,
        event.discipline,
        event.status,
        event.region,
        event.municipality,
        event.locationName,
        event.startsAtUtc,
        event.registrationClosesAtUtc,
        event.timezone,
        event.regulationSummary,
        event.cancellationPolicySummary,
        event.publicContactEmail,
        publishedAtUtc,
        timestamp,
      ],
    );
  }

  for (const ops of derived.eventPrivateOps) {
    await tx.query(
      `INSERT INTO public.event_private_ops (
         event_id, organization_id, internal_notes, private_ops_contact_email,
         private_ops_phone, commercial_notes, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, NULL, $5, $6)
       ON CONFLICT (event_id) DO UPDATE SET
         organization_id = EXCLUDED.organization_id,
         internal_notes = EXCLUDED.internal_notes,
         private_ops_contact_email = EXCLUDED.private_ops_contact_email,
         private_ops_phone = NULL,
         commercial_notes = EXCLUDED.commercial_notes,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        ops.eventId,
        ops.organizationId,
        ops.internalNotes,
        ops.privateOpsContactEmail,
        ops.commercialNotes,
        timestamp,
      ],
    );
  }

  for (const event of dataset.events) {
    for (const modality of event.modalities) {
      await tx.query(
        `INSERT INTO public.event_modalities (
           id, event_id, name, distance_meters, elevation_gain_meters, level,
           time_limit_minutes, capacity_limit, reserved_count, created_at_utc, updated_at_utc
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
         ON CONFLICT (id) DO UPDATE SET
           event_id = EXCLUDED.event_id,
           name = EXCLUDED.name,
           distance_meters = EXCLUDED.distance_meters,
           elevation_gain_meters = EXCLUDED.elevation_gain_meters,
           level = EXCLUDED.level,
           time_limit_minutes = EXCLUDED.time_limit_minutes,
           capacity_limit = EXCLUDED.capacity_limit,
           reserved_count = EXCLUDED.reserved_count,
           updated_at_utc = EXCLUDED.updated_at_utc`,
        [
          modality.id,
          event.id,
          modality.name,
          modality.distanceMeters,
          modality.elevationGainMeters,
          modality.level,
          modality.timeLimitMinutes,
          modality.capacityLimit,
          modality.reservedCount,
          timestamp,
        ],
      );

      for (const tier of modality.priceTiers) {
        await tx.query(
          `INSERT INTO public.price_tiers (
             id, event_modality_id, label, amount_cents, management_fee_cents,
             total_cents, currency, valid_from_utc, valid_until_utc, max_quantity,
             created_at_utc, updated_at_utc
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
           ON CONFLICT (id) DO UPDATE SET
             event_modality_id = EXCLUDED.event_modality_id,
             label = EXCLUDED.label,
             amount_cents = EXCLUDED.amount_cents,
             management_fee_cents = EXCLUDED.management_fee_cents,
             total_cents = EXCLUDED.total_cents,
             currency = EXCLUDED.currency,
             valid_from_utc = EXCLUDED.valid_from_utc,
             valid_until_utc = EXCLUDED.valid_until_utc,
             max_quantity = EXCLUDED.max_quantity,
             updated_at_utc = EXCLUDED.updated_at_utc`,
          [
            tier.id,
            modality.id,
            tier.label,
            tier.amountCents,
            tier.managementFeeCents,
            tier.totalCents,
            tier.currency,
            tier.validFromUtc,
            tier.validUntilUtc,
            tier.maxQuantity,
            timestamp,
          ],
        );
      }
    }
  }

  for (const media of derived.eventMedia) {
    await tx.query(
      `INSERT INTO public.event_media (
         id, event_id, sort_order, storage_path, mime_type, size_bytes,
         width_px, height_px, exif_stripped, is_decorative, alt_text,
         rights_owner, provenance_note, created_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, false, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET
         event_id = EXCLUDED.event_id,
         sort_order = EXCLUDED.sort_order,
         storage_path = EXCLUDED.storage_path,
         mime_type = EXCLUDED.mime_type,
         size_bytes = EXCLUDED.size_bytes,
         width_px = EXCLUDED.width_px,
         height_px = EXCLUDED.height_px,
         exif_stripped = true,
         is_decorative = false,
         alt_text = EXCLUDED.alt_text,
         rights_owner = EXCLUDED.rights_owner,
         provenance_note = EXCLUDED.provenance_note`,
      [
        media.id,
        media.eventId,
        media.sortOrder,
        media.storagePath,
        media.mimeType,
        media.sizeBytes,
        media.widthPx,
        media.heightPx,
        media.altText,
        media.rightsOwner,
        media.provenanceNote,
        timestamp,
      ],
    );
  }
}

async function upsertRegistrationsAndConsents(
  tx: DbTransaction,
  dataset: SyntheticDataset,
  derived: DerivedSeedRecords,
): Promise<void> {
  for (const fav of dataset.favourites) {
    await tx.query(
      `INSERT INTO public.favourites (user_id, event_id, created_at_utc)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, event_id) DO UPDATE SET
         created_at_utc = EXCLUDED.created_at_utc`,
      [fav.userId, fav.eventId, fav.createdAtUtc],
    );
  }

  for (const reg of dataset.registrations) {
    const draftExpiresAtUtc =
      reg.status === "DRAFT" ? addMinutesUtc(reg.updatedAtUtc, 24 * 60) : null;
    const reservedUntilUtc =
      reg.status === "PENDING_PAYMENT" ? addMinutesUtc(reg.updatedAtUtc, 15) : null;

    await tx.query(
      `INSERT INTO public.registrations (
         id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
         status, unit_amount_cents, fee_cents, total_cents, currency,
         draft_expires_at_utc, reserved_until_utc, confirmed_at_utc,
         created_at_utc, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       ON CONFLICT (id) DO UPDATE SET
         registration_code = EXCLUDED.registration_code,
         user_id = EXCLUDED.user_id,
         event_id = EXCLUDED.event_id,
         event_modality_id = EXCLUDED.event_modality_id,
         price_tier_id = EXCLUDED.price_tier_id,
         status = EXCLUDED.status,
         unit_amount_cents = EXCLUDED.unit_amount_cents,
         fee_cents = EXCLUDED.fee_cents,
         total_cents = EXCLUDED.total_cents,
         currency = EXCLUDED.currency,
         draft_expires_at_utc = EXCLUDED.draft_expires_at_utc,
         reserved_until_utc = EXCLUDED.reserved_until_utc,
         confirmed_at_utc = EXCLUDED.confirmed_at_utc,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        reg.id,
        reg.registrationCode,
        reg.userId,
        reg.eventId,
        reg.eventModalityId,
        reg.priceTierId,
        reg.status,
        reg.unitAmountCents,
        reg.feeCents,
        reg.totalCents,
        reg.currency,
        draftExpiresAtUtc,
        reservedUntilUtc,
        reg.confirmedAtUtc,
        reg.createdAtUtc,
        reg.updatedAtUtc,
      ],
    );

    await tx.query(
      `INSERT INTO public.registration_participants (
         id, registration_id, full_name, email, birth_date, phone, emergency_contact,
         club_or_team, document_type, document_number, anonymized_at_utc,
         created_at_utc, updated_at_utc
       )
       VALUES ($1, $2, $3, $4, NULL, NULL, NULL, $5, NULL, NULL, NULL, $6, $7)
       ON CONFLICT (id) DO UPDATE SET
         registration_id = EXCLUDED.registration_id,
         full_name = EXCLUDED.full_name,
         email = EXCLUDED.email,
         birth_date = NULL,
         phone = NULL,
         emergency_contact = NULL,
         club_or_team = EXCLUDED.club_or_team,
         document_type = NULL,
         document_number = NULL,
         anonymized_at_utc = NULL,
         updated_at_utc = EXCLUDED.updated_at_utc`,
      [
        reg.participant.id,
        reg.id,
        reg.participant.fullName,
        reg.participant.email,
        reg.participant.clubOrTeam,
        reg.createdAtUtc,
        reg.updatedAtUtc,
      ],
    );
  }

  for (const consent of derived.consentRecords) {
    await tx.query(
      `INSERT INTO public.consent_records (
         id, user_id, registration_id, purpose, consent_version, granted,
         acted_at_utc, actor_id, evidence_context
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [
        consent.id,
        consent.userId,
        consent.registrationId,
        consent.purpose,
        consent.consentVersion,
        consent.granted,
        consent.actedAtUtc,
        consent.actorId,
        consent.evidenceContext,
      ],
    );
  }
}

async function upsertPaymentsAndLogs(
  tx: DbTransaction,
  dataset: SyntheticDataset,
  derived: DerivedSeedRecords,
): Promise<void> {
  // Preserve SEC-CTRL-04 immutable FAILED payment rows by skipping conflicting updates on FAILED status.
  for (const payment of dataset.payments) {
    await tx.query(
      `INSERT INTO public.payments (
         id, registration_id, reconciled_from_payment_id, provider, mode, status,
         amount_cents, currency, idempotency_key, provider_checkout_session_id,
         provider_payment_intent_id, created_at_utc, succeeded_at_utc, refunded_at_utc
       )
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (id) DO UPDATE SET
         registration_id = EXCLUDED.registration_id,
         reconciled_from_payment_id = EXCLUDED.reconciled_from_payment_id,
         provider = EXCLUDED.provider,
         mode = EXCLUDED.mode,
         status = EXCLUDED.status,
         amount_cents = EXCLUDED.amount_cents,
         currency = EXCLUDED.currency,
         idempotency_key = EXCLUDED.idempotency_key,
         provider_checkout_session_id = EXCLUDED.provider_checkout_session_id,
         provider_payment_intent_id = EXCLUDED.provider_payment_intent_id,
         succeeded_at_utc = EXCLUDED.succeeded_at_utc,
         refunded_at_utc = EXCLUDED.refunded_at_utc
       WHERE public.payments.status <> 'FAILED'`,
      [
        payment.id,
        payment.registrationId,
        payment.provider,
        payment.mode,
        payment.status,
        payment.amountCents,
        payment.currency,
        payment.idempotencyKey,
        payment.providerSessionRef,
        payment.providerIntentRef,
        payment.createdAtUtc,
        payment.succeededAtUtc,
        payment.refundedAtUtc,
      ],
    );
  }

  for (const webhook of derived.paymentWebhookEvents) {
    await tx.query(
      `INSERT INTO public.payment_webhook_events (
         id, provider, provider_event_id, event_type, processing_status,
         payment_id, sanitized_summary, received_at_utc, processed_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       ON CONFLICT (id) DO UPDATE SET
         provider = EXCLUDED.provider,
         provider_event_id = EXCLUDED.provider_event_id,
         event_type = EXCLUDED.event_type,
         processing_status = EXCLUDED.processing_status,
         payment_id = EXCLUDED.payment_id,
         sanitized_summary = EXCLUDED.sanitized_summary,
         received_at_utc = EXCLUDED.received_at_utc,
         processed_at_utc = EXCLUDED.processed_at_utc`,
      [
        webhook.id,
        webhook.provider,
        webhook.providerEventId,
        webhook.eventType,
        webhook.processingStatus,
        webhook.paymentId,
        JSON.stringify(webhook.sanitizedSummary),
        webhook.receivedAtUtc,
        webhook.processedAtUtc,
      ],
    );
  }

  for (const comm of derived.communicationLogs) {
    await tx.query(
      `INSERT INTO public.communication_logs (
         id, idempotency_key, registration_id, event_id, recipient_user_id,
         communication_type, provider, provider_message_id, status,
         template_version, created_at_utc, sent_at_utc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET
         idempotency_key = EXCLUDED.idempotency_key,
         registration_id = EXCLUDED.registration_id,
         event_id = EXCLUDED.event_id,
         recipient_user_id = EXCLUDED.recipient_user_id,
         communication_type = EXCLUDED.communication_type,
         provider = EXCLUDED.provider,
         provider_message_id = EXCLUDED.provider_message_id,
         status = EXCLUDED.status,
         template_version = EXCLUDED.template_version,
         created_at_utc = EXCLUDED.created_at_utc,
         sent_at_utc = EXCLUDED.sent_at_utc`,
      [
        comm.id,
        comm.idempotencyKey,
        comm.registrationId,
        comm.eventId,
        comm.recipientUserId,
        comm.communicationType,
        comm.provider,
        comm.providerMessageId,
        comm.status,
        comm.templateVersion,
        comm.createdAtUtc,
        comm.sentAtUtc,
      ],
    );
  }

  for (const audit of derived.auditLogs) {
    await tx.query(
      `INSERT INTO public.audit_logs (
         id, created_at_utc, correlation_id, actor_id, actor_role,
         organization_id, action, resource_type, resource_id, reason, metadata_safe
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
       ON CONFLICT (id) DO NOTHING`,
      [
        audit.id,
        audit.createdAtUtc,
        audit.correlationId,
        audit.actorId,
        audit.actorRole,
        audit.organizationId,
        audit.action,
        audit.resourceType,
        audit.resourceId,
        audit.reason,
        JSON.stringify(audit.metadataSafe),
      ],
    );
  }
}

/** Collects row counts for all 17 business tables and financial totals inside a DB transaction. */
export async function collectDatabaseSeedSnapshot(
  tx: DbTransaction,
): Promise<DatabaseSeedSnapshot> {
  const countEntries: Array<readonly [BusinessTableName, number]> = [];
  for (const [tableName, sql] of TABLE_COUNT_QUERIES) {
    const res = await tx.query<{ count: number }>(sql);
    countEntries.push([tableName, Number(res.rows[0]?.count ?? 0)]);
  }

  const regTotalsRes = await tx.query<{ total_cents: string }>(
    "SELECT COALESCE(SUM(total_cents), 0)::bigint::text AS total_cents FROM public.registrations",
  );
  const payTotalsRes = await tx.query<{ amount_cents: string }>(
    "SELECT COALESCE(SUM(amount_cents), 0)::bigint::text AS amount_cents FROM public.payments",
  );
  const tierTotalsRes = await tx.query<{ total_cents: string }>(
    "SELECT COALESCE(SUM(total_cents), 0)::bigint::text AS total_cents FROM public.price_tiers",
  );

  return {
    tableCounts: Object.fromEntries(countEntries) as Record<BusinessTableName, number>,
    totals: {
      registrationsTotalCents: Number(regTotalsRes.rows[0]?.total_cents ?? "0"),
      paymentsAmountCents: Number(payTotalsRes.rows[0]?.amount_cents ?? "0"),
      priceTiersTotalCents: Number(tierTotalsRes.rows[0]?.total_cents ?? "0"),
    },
  };
}

/** Validates environment and dataset, then applies the deterministic idempotent seed transactionally. */
export async function seedDeterministicDataset(
  options: {
    executor?: DbExecutor;
    rawEnv?: RawEnvInput;
    datasetPath?: string;
  } = {},
): Promise<SeedExecutionResult> {
  const env = assertSeedEnvironmentAllowed(options.rawEnv ?? process.env);
  const dataset = loadAndValidateSeedDataset(options.datasetPath ?? DEFAULT_SEED_DATASET_PATH);
  const derived = buildDerivedSeedRecords(dataset);

  const snapshot = await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: SEED_CORRELATION_ID,
      reason: `Deterministic idempotent synthetic seed (${dataset.datasetId})`,
    },
    async (tx) => {
      await upsertOrganizationsAndAccounts(tx, dataset);
      await upsertEventsAndCatalog(tx, dataset, derived);
      await upsertRegistrationsAndConsents(tx, dataset, derived);
      await upsertPaymentsAndLogs(tx, dataset, derived);
      return collectDatabaseSeedSnapshot(tx);
    },
    options.executor,
  );

  return {
    datasetId: dataset.datasetId,
    schemaVersion: dataset.schemaVersion,
    envTarget: env.APP_ENV,
    snapshot,
  };
}

function parseSeedCliArgs(argv: string[]): { datasetPath: string } {
  let datasetPath = DEFAULT_SEED_DATASET_PATH;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (arg === "--dataset") {
      const value = argv.at(i + 1);
      if (!value) {
        throw new Error("Missing value after --dataset.");
      }
      datasetPath = value;
      i += 1;
    } else if (arg?.startsWith("--dataset=")) {
      const value = arg.slice("--dataset=".length);
      if (!value) {
        throw new Error("Missing value after --dataset=.");
      }
      datasetPath = value;
    } else {
      throw new Error(`Invalid argument: ${String(arg)}`);
    }
  }
  return { datasetPath };
}

function isDirectCliRun(): boolean {
  const entry = process.argv.at(1);
  if (!entry) {
    return false;
  }
  return pathToFileURL(path.resolve(entry)).href === import.meta.url;
}

async function main(): Promise<void> {
  try {
    const { datasetPath } = parseSeedCliArgs(process.argv.slice(2));
    const result = await seedDeterministicDataset({ datasetPath });
    process.stdout.write(
      `[DB_SEED] PASS (dataset=${result.datasetId}, env=${result.envTarget}, orgs=${String(result.snapshot.tableCounts.organizations)}, events=${String(result.snapshot.tableCounts.events)}, registrations=${String(result.snapshot.tableCounts.registrations)}, payments=${String(result.snapshot.tableCounts.payments)})\n`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[DB_SEED] FAIL error=${message}\n`);
    process.exitCode = 1;
  } finally {
    await closeAdminDbExecutor();
  }
}

if (isDirectCliRun()) {
  void main();
}
