import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import { withSystemBypassTx } from "../../src/shared/infrastructure/db/admin-client";
import {
  applyMigrations,
  listMigrationFiles,
  resolveInsideRepo,
  verifySchemaBaseline,
  withEphemeralPg,
  writeReportFile,
  type EphemeralDbMode,
} from "./with-ephemeral-pg";

interface SyntheticNMinus1Fixture {
  readonly users: ReadonlyArray<{
    readonly id: string;
    readonly email: string;
    readonly platformRole: string;
    readonly mfaEnabled: boolean;
  }>;
  readonly athleteProfile: {
    readonly userId: string;
    readonly fullName: string;
    readonly municipality: string;
    readonly preferredDisciplines: readonly string[];
    readonly preferredLevel: string;
  };
  readonly organizations: ReadonlyArray<{
    readonly id: string;
    readonly slug: string;
    readonly displayName: string;
    readonly municipality: string;
    readonly publicContactEmail: string;
  }>;
  readonly memberships: ReadonlyArray<{
    readonly id: string;
    readonly organizationId: string;
    readonly userId: string | null;
    readonly orgRole: string;
    readonly status: string;
    readonly acceptedAtUtc?: string;
    readonly invitedEmail?: string;
    readonly invitationTokenHash?: string;
    readonly invitationExpiresAtUtc?: string;
  }>;
  readonly events: ReadonlyArray<{
    readonly id: string;
    readonly organizationId: string;
    readonly slug: string;
    readonly title: string;
    readonly discipline: string;
    readonly status: string;
    readonly municipality: string;
    readonly locationName: string;
    readonly startsAtUtc: string;
    readonly registrationClosesAtUtc: string;
    readonly publicContactEmail: string;
  }>;
  readonly eventPrivateOps: {
    readonly eventId: string;
    readonly organizationId: string;
    readonly internalNotes: string;
    readonly privateOpsContactEmail: string;
    readonly commercialNotes: string;
  };
  readonly modality: {
    readonly id: string;
    readonly eventId: string;
    readonly name: string;
    readonly distanceMeters: number;
    readonly elevationGainMeters: number;
    readonly level: string;
    readonly timeLimitMinutes: number;
    readonly capacityLimit: number;
    readonly reservedCount: number;
  };
  readonly priceTier: {
    readonly id: string;
    readonly eventModalityId: string;
    readonly label: string;
    readonly amountCents: number;
    readonly managementFeeCents: number;
    readonly totalCents: number;
    readonly validFromUtc: string;
    readonly validUntilUtc: string;
    readonly maxQuantity: number;
  };
  readonly eventMedia: {
    readonly id: string;
    readonly eventId: string;
    readonly storagePath: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly widthPx: number;
    readonly heightPx: number;
    readonly altText: string;
    readonly rightsOwner: string;
  };
  readonly favourite: {
    readonly userId: string;
    readonly eventId: string;
  };
  readonly registration: {
    readonly id: string;
    readonly registrationCode: string;
    readonly userId: string;
    readonly eventId: string;
    readonly eventModalityId: string;
    readonly priceTierId: string;
    readonly status: string;
    readonly unitAmountCents: number;
    readonly feeCents: number;
    readonly totalCents: number;
    readonly confirmedAtUtc: string;
    readonly participant: {
      readonly id: string;
      readonly fullName: string;
      readonly email: string;
      readonly clubOrTeam: string;
    };
  };
  readonly consentRecord: {
    readonly id: string;
    readonly userId: string;
    readonly registrationId: string;
    readonly purpose: string;
    readonly consentVersion: string;
    readonly granted: boolean;
    readonly actorId: string;
  };
  readonly payment: {
    readonly id: string;
    readonly registrationId: string;
    readonly status: string;
    readonly amountCents: number;
    readonly idempotencyKey: string;
    readonly providerCheckoutSessionId: string;
    readonly providerPaymentIntentId: string;
    readonly succeededAtUtc: string;
  };
  readonly paymentWebhookEvent: {
    readonly id: string;
    readonly providerEventId: string;
    readonly eventType: string;
    readonly processingStatus: string;
    readonly paymentId: string;
    readonly processedAtUtc: string;
  };
  readonly communicationLog: {
    readonly id: string;
    readonly idempotencyKey: string;
    readonly registrationId: string;
    readonly eventId: string;
    readonly recipientUserId: string;
    readonly communicationType: string;
    readonly status: string;
    readonly templateVersion: string;
    readonly sentAtUtc: string;
  };
  readonly auditLog: {
    readonly id: string;
    readonly correlationId: string;
    readonly actorId: string;
    readonly actorRole: string;
    readonly organizationId: string;
    readonly action: string;
    readonly resourceType: string;
    readonly resourceId: string;
  };
}

export interface MigratePreviousReport {
  readonly token: "DB_MIGRATE_FROM_PREVIOUS";
  readonly status: "PASS" | "FAIL";
  readonly mode: EphemeralDbMode;
  readonly baselineMarkerCount: number;
  readonly appliedFromPreviousVersions: readonly string[];
  readonly idempotentRetrySkippedVersions: readonly string[];
  readonly tableCounts: Record<string, number>;
  readonly referentialIntegrityErrors: number;
  readonly forceRlsTableCount: number;
  readonly timestampUtc: string;
}

function parseReportArg(argv: string[], defaultPath: string): string {
  let reportPath = defaultPath;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (arg === "--report") {
      const value = argv.at(i + 1);
      if (!value) {
        throw new Error("Missing value after --report.");
      }
      reportPath = value;
      i += 1;
    } else if (arg?.startsWith("--report=")) {
      const value = arg.slice("--report=".length);
      if (!value) {
        throw new Error("Missing value after --report=.");
      }
      reportPath = value;
    } else {
      throw new Error(`Invalid argument: ${String(arg)}`);
    }
  }
  return reportPath;
}

function loadBaselineFixtures(): {
  baselineSql: string;
  fixture: SyntheticNMinus1Fixture;
} {
  const baselineSqlPath = resolveInsideRepo("scripts/db/fixtures/n-minus-1-baseline.sql");
  const fixtureJsonPath = resolveInsideRepo("scripts/db/fixtures/n-minus-1-synthetic.json");

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
  const baselineSql = fs.readFileSync(baselineSqlPath, "utf8").replace(/\r\n/g, "\n");
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
  const rawFixture = JSON.parse(fs.readFileSync(fixtureJsonPath, "utf8")) as unknown;
  assertNoBannedMockData(rawFixture);

  return {
    baselineSql,
    fixture: rawFixture as SyntheticNMinus1Fixture,
  };
}

export async function runMigrateFromPrevious(
  options: { mode?: string; databaseUrl?: string; reportPath?: string } = {},
): Promise<MigratePreviousReport> {
  const { baselineSql, fixture } = loadBaselineFixtures();
  const migrations = listMigrationFiles();

  const report = await withEphemeralPg(async (handle) => {
    if (migrations.length > 1) {
      await applyMigrations(handle, { maxCount: migrations.length - 1 });
    } else {
      await handle.execSql(baselineSql);
    }

    const markerResult = await handle.executor.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM public.oak_n_minus_1_baseline_marker",
    );
    const baselineMarkerCount = Number(markerResult.rows[0]?.count ?? "0");
    if (migrations.length === 1 && baselineMarkerCount !== 1) {
      throw new Error("Expected exactly 1 N-1 baseline marker row before upgrading to N.");
    }

    const upgradeResult = await applyMigrations(handle);
    if (upgradeResult.appliedVersions.length === 0) {
      throw new Error("Expected migration N to apply over N-1 baseline.");
    }

    const idempotentRetry = await applyMigrations(handle);
    if (idempotentRetry.appliedVersions.length !== 0) {
      throw new Error("Idempotent migration retry after N-1 upgrade unexpectedly re-applied.");
    }

    const baselineCheck = await verifySchemaBaseline(handle.executor);

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "f9000000-0000-4000-8000-000000000001",
        reason: "Populate synthetic N-1 fixture across all 17 tables to verify FK integrity",
      },
      async (tx) => {
        for (const user of fixture.users) {
          await tx.query(
            `INSERT INTO public.users (id, email, platform_role, mfa_enabled)
             VALUES ($1, $2, $3, $4)`,
            [user.id, user.email, user.platformRole, user.mfaEnabled],
          );
        }

        await tx.query(
          `INSERT INTO public.athlete_profiles
             (user_id, full_name, municipality, preferred_disciplines, preferred_level)
           VALUES ($1, $2, $3, $4::text[], $5)`,
          [
            fixture.athleteProfile.userId,
            fixture.athleteProfile.fullName,
            fixture.athleteProfile.municipality,
            fixture.athleteProfile.preferredDisciplines,
            fixture.athleteProfile.preferredLevel,
          ],
        );

        for (const org of fixture.organizations) {
          await tx.query(
            `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email)
             VALUES ($1, $2, $3, $4, $5)`,
            [org.id, org.slug, org.displayName, org.municipality, org.publicContactEmail],
          );
        }

        for (const m of fixture.memberships) {
          await tx.query(
            `INSERT INTO public.organization_memberships
               (id, organization_id, user_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc, accepted_at_utc)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              m.id,
              m.organizationId,
              m.userId,
              m.orgRole,
              m.status,
              m.invitedEmail ?? null,
              m.invitationTokenHash ?? null,
              m.invitationExpiresAtUtc ?? null,
              m.acceptedAtUtc ?? null,
            ],
          );
        }

        for (const ev of fixture.events) {
          await tx.query(
            `INSERT INTO public.events
               (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
              ev.id,
              ev.organizationId,
              ev.slug,
              ev.title,
              ev.discipline,
              ev.status,
              ev.municipality,
              ev.locationName,
              ev.startsAtUtc,
              ev.registrationClosesAtUtc,
              ev.publicContactEmail,
            ],
          );
        }

        await tx.query(
          `INSERT INTO public.event_private_ops
             (event_id, organization_id, internal_notes, private_ops_contact_email, commercial_notes)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            fixture.eventPrivateOps.eventId,
            fixture.eventPrivateOps.organizationId,
            fixture.eventPrivateOps.internalNotes,
            fixture.eventPrivateOps.privateOpsContactEmail,
            fixture.eventPrivateOps.commercialNotes,
          ],
        );

        await tx.query(
          `INSERT INTO public.event_modalities
             (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            fixture.modality.id,
            fixture.modality.eventId,
            fixture.modality.name,
            fixture.modality.distanceMeters,
            fixture.modality.elevationGainMeters,
            fixture.modality.level,
            fixture.modality.timeLimitMinutes,
            fixture.modality.capacityLimit,
            fixture.modality.reservedCount,
          ],
        );

        await tx.query(
          `INSERT INTO public.price_tiers
             (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            fixture.priceTier.id,
            fixture.priceTier.eventModalityId,
            fixture.priceTier.label,
            fixture.priceTier.amountCents,
            fixture.priceTier.managementFeeCents,
            fixture.priceTier.totalCents,
            fixture.priceTier.validFromUtc,
            fixture.priceTier.validUntilUtc,
            fixture.priceTier.maxQuantity,
          ],
        );

        await tx.query(
          `INSERT INTO public.event_media
             (id, event_id, storage_path, mime_type, size_bytes, width_px, height_px, exif_stripped, is_decorative, alt_text, rights_owner)
           VALUES ($1, $2, $3, $4, $5, $6, $7, true, false, $8, $9)`,
          [
            fixture.eventMedia.id,
            fixture.eventMedia.eventId,
            fixture.eventMedia.storagePath,
            fixture.eventMedia.mimeType,
            fixture.eventMedia.sizeBytes,
            fixture.eventMedia.widthPx,
            fixture.eventMedia.heightPx,
            fixture.eventMedia.altText,
            fixture.eventMedia.rightsOwner,
          ],
        );

        await tx.query(`INSERT INTO public.favourites (user_id, event_id) VALUES ($1, $2)`, [
          fixture.favourite.userId,
          fixture.favourite.eventId,
        ]);

        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            fixture.registration.id,
            fixture.registration.registrationCode,
            fixture.registration.userId,
            fixture.registration.eventId,
            fixture.registration.eventModalityId,
            fixture.registration.priceTierId,
            fixture.registration.status,
            fixture.registration.unitAmountCents,
            fixture.registration.feeCents,
            fixture.registration.totalCents,
            fixture.registration.confirmedAtUtc,
          ],
        );

        await tx.query(
          `INSERT INTO public.consent_records
             (id, user_id, registration_id, purpose, consent_version, granted, actor_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            fixture.consentRecord.id,
            fixture.consentRecord.userId,
            fixture.consentRecord.registrationId,
            fixture.consentRecord.purpose,
            fixture.consentRecord.consentVersion,
            fixture.consentRecord.granted,
            fixture.consentRecord.actorId,
          ],
        );

        await tx.query(
          `INSERT INTO public.registration_participants
             (id, registration_id, full_name, email, club_or_team)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            fixture.registration.participant.id,
            fixture.registration.id,
            fixture.registration.participant.fullName,
            fixture.registration.participant.email,
            fixture.registration.participant.clubOrTeam,
          ],
        );

        await tx.query(
          `INSERT INTO public.payments
             (id, registration_id, status, amount_cents, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            fixture.payment.id,
            fixture.payment.registrationId,
            fixture.payment.status,
            fixture.payment.amountCents,
            fixture.payment.idempotencyKey,
            fixture.payment.providerCheckoutSessionId,
            fixture.payment.providerPaymentIntentId,
            fixture.payment.succeededAtUtc,
          ],
        );

        await tx.query(
          `INSERT INTO public.payment_webhook_events
             (id, provider_event_id, event_type, processing_status, payment_id, processed_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            fixture.paymentWebhookEvent.id,
            fixture.paymentWebhookEvent.providerEventId,
            fixture.paymentWebhookEvent.eventType,
            fixture.paymentWebhookEvent.processingStatus,
            fixture.paymentWebhookEvent.paymentId,
            fixture.paymentWebhookEvent.processedAtUtc,
          ],
        );

        await tx.query(
          `INSERT INTO public.communication_logs
             (id, idempotency_key, registration_id, event_id, recipient_user_id, communication_type, status, template_version, sent_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            fixture.communicationLog.id,
            fixture.communicationLog.idempotencyKey,
            fixture.communicationLog.registrationId,
            fixture.communicationLog.eventId,
            fixture.communicationLog.recipientUserId,
            fixture.communicationLog.communicationType,
            fixture.communicationLog.status,
            fixture.communicationLog.templateVersion,
            fixture.communicationLog.sentAtUtc,
          ],
        );

        await tx.query(
          `INSERT INTO public.audit_logs
             (id, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            fixture.auditLog.id,
            fixture.auditLog.correlationId,
            fixture.auditLog.actorId,
            fixture.auditLog.actorRole,
            fixture.auditLog.organizationId,
            fixture.auditLog.action,
            fixture.auditLog.resourceType,
            fixture.auditLog.resourceId,
          ],
        );
      },
      handle.executor,
    );

    const countsResult = await handle.executor.query<{
      users_cnt: string;
      athlete_profiles_cnt: string;
      consent_records_cnt: string;
      organizations_cnt: string;
      organization_memberships_cnt: string;
      events_cnt: string;
      event_private_ops_cnt: string;
      event_modalities_cnt: string;
      price_tiers_cnt: string;
      event_media_cnt: string;
      favourites_cnt: string;
      registrations_cnt: string;
      registration_participants_cnt: string;
      payments_cnt: string;
      payment_webhook_events_cnt: string;
      communication_logs_cnt: string;
      audit_logs_cnt: string;
      reconciled_join_cnt: string;
    }>(`
      SELECT
        (SELECT COUNT(*)::text FROM public.users) AS users_cnt,
        (SELECT COUNT(*)::text FROM public.athlete_profiles) AS athlete_profiles_cnt,
        (SELECT COUNT(*)::text FROM public.consent_records) AS consent_records_cnt,
        (SELECT COUNT(*)::text FROM public.organizations) AS organizations_cnt,
        (SELECT COUNT(*)::text FROM public.organization_memberships) AS organization_memberships_cnt,
        (SELECT COUNT(*)::text FROM public.events) AS events_cnt,
        (SELECT COUNT(*)::text FROM public.event_private_ops) AS event_private_ops_cnt,
        (SELECT COUNT(*)::text FROM public.event_modalities) AS event_modalities_cnt,
        (SELECT COUNT(*)::text FROM public.price_tiers) AS price_tiers_cnt,
        (SELECT COUNT(*)::text FROM public.event_media) AS event_media_cnt,
        (SELECT COUNT(*)::text FROM public.favourites) AS favourites_cnt,
        (SELECT COUNT(*)::text FROM public.registrations) AS registrations_cnt,
        (SELECT COUNT(*)::text FROM public.registration_participants) AS registration_participants_cnt,
        (SELECT COUNT(*)::text FROM public.payments) AS payments_cnt,
        (SELECT COUNT(*)::text FROM public.payment_webhook_events) AS payment_webhook_events_cnt,
        (SELECT COUNT(*)::text FROM public.communication_logs) AS communication_logs_cnt,
        (SELECT COUNT(*)::text FROM public.audit_logs) AS audit_logs_cnt,
        (SELECT COUNT(*)::text
         FROM public.payments p
         JOIN public.registrations r ON r.id = p.registration_id
         JOIN public.registration_participants rp ON rp.registration_id = r.id
         JOIN public.event_modalities em ON em.id = r.event_modality_id
         JOIN public.events e ON e.id = em.event_id
         JOIN public.event_private_ops epo ON epo.event_id = e.id AND epo.organization_id = e.organization_id
         WHERE p.amount_cents = r.total_cents) AS reconciled_join_cnt
    `);

    const row = countsResult.rows[0];
    if (!row || Number(row.reconciled_join_cnt) !== 1) {
      throw new Error("Referential integrity join check failed after N-1 -> N migration.");
    }

    const tableCounts: Record<string, number> = {
      users: Number(row.users_cnt),
      athlete_profiles: Number(row.athlete_profiles_cnt),
      consent_records: Number(row.consent_records_cnt),
      organizations: Number(row.organizations_cnt),
      organization_memberships: Number(row.organization_memberships_cnt),
      events: Number(row.events_cnt),
      event_private_ops: Number(row.event_private_ops_cnt),
      event_modalities: Number(row.event_modalities_cnt),
      price_tiers: Number(row.price_tiers_cnt),
      event_media: Number(row.event_media_cnt),
      favourites: Number(row.favourites_cnt),
      registrations: Number(row.registrations_cnt),
      registration_participants: Number(row.registration_participants_cnt),
      payments: Number(row.payments_cnt),
      payment_webhook_events: Number(row.payment_webhook_events_cnt),
      communication_logs: Number(row.communication_logs_cnt),
      audit_logs: Number(row.audit_logs_cnt),
    };

    for (const [tableName, count] of Object.entries(tableCounts)) {
      if (count < 1) {
        throw new Error(`Expected >= 1 synthetic row in ${tableName}, got ${String(count)}.`);
      }
    }

    return {
      token: "DB_MIGRATE_FROM_PREVIOUS" as const,
      status: "PASS" as const,
      mode: handle.mode,
      baselineMarkerCount,
      appliedFromPreviousVersions: upgradeResult.appliedVersions,
      idempotentRetrySkippedVersions: idempotentRetry.skippedVersions,
      tableCounts,
      referentialIntegrityErrors: 0,
      forceRlsTableCount: baselineCheck.forceRlsTableCount,
      timestampUtc: new Date().toISOString(),
    };
  }, options);

  if (options.reportPath) {
    writeReportFile(options.reportPath, report);
  }

  return report;
}

function isDirectCliRun(): boolean {
  const entry = process.argv.at(1);
  if (!entry) {
    return false;
  }
  return pathToFileURL(path.resolve(entry)).href === import.meta.url;
}

async function main(): Promise<void> {
  const reportPath = parseReportArg(process.argv.slice(2), "reports/db/migrate-previous.json");
  try {
    const report = await runMigrateFromPrevious({ reportPath });
    process.stdout.write(
      `[DB_MIGRATE_FROM_PREVIOUS] PASS (mode=${report.mode}, tables=17/17, forceRls=${report.forceRlsTableCount}/17, refErrors=0) -> ${reportPath}\n`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeReportFile(reportPath, {
      token: "DB_MIGRATE_FROM_PREVIOUS",
      status: "FAIL",
      error: message,
      timestampUtc: new Date().toISOString(),
    });
    process.stderr.write(`[DB_MIGRATE_FROM_PREVIOUS] FAIL error=${message}\n`);
    process.exit(1);
  }
}

if (isDirectCliRun()) {
  void main();
}
