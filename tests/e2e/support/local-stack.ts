import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { DEFAULT_SEED_DATASET_PATH, seedDeterministicDataset } from "../../../scripts/db/seed";
import { applyMigrations, type EphemeralPgHandle } from "../../../scripts/db/with-ephemeral-pg";
import { createPgliteDbExecutor } from "../../../src/shared/infrastructure/db/pool";

export const E2E_VERIFIED_ATHLETE_ID = "20000000-0000-4000-8000-000000000010";
export const E2E_VERIFIED_ATHLETE_EMAIL = "atleta-e2e@test.oak.invalid";
export const E2E_SECOND_ATHLETE_ID = "20000000-0000-4000-8000-000000000011";
export const E2E_SECOND_ATHLETE_EMAIL = "atleta-b-e2e@test.oak.invalid";
export const E2E_ADMIN_ID = "20000000-0000-4000-8000-000000000012";
export const E2E_ADMIN_EMAIL = "admin-e2e@test.oak.invalid";
export const E2E_SAMPLE_EVENT_ID = "40000000-0000-4000-8000-000000000001";
export const E2E_PUBLISHED_EVENT_SLUG = "trail-puentes-viejas-lozoya";
export const E2E_CANONICAL_PUBLISHED_COUNT = 6;
export const E2E_PAGINATION_EXTRA_EVENTS_COUNT = 7;
export const E2E_TOTAL_PUBLISHED_EVENTS_COUNT =
  E2E_CANONICAL_PUBLISHED_COUNT + E2E_PAGINATION_EXTRA_EVENTS_COUNT;

const ORG_TRAIL_ID = "10000000-0000-4000-8000-000000000001";
const ORG_RUNNING_ID = "10000000-0000-4000-8000-000000000002";

interface E2ePaginationEventFixture {
  readonly id: string;
  readonly modalityId: string;
  readonly priceTierId: string;
  readonly organizationId: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: "trail" | "running";
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly modalityName: string;
  readonly distanceMeters: number;
  readonly elevationGainMeters: number;
  readonly level: "INICIACION" | "MEDIO" | "AVANZADO";
  readonly timeLimitMinutes: number;
  readonly capacityLimit: number;
  readonly reservedCount: number;
  readonly amountCents: number;
  readonly managementFeeCents: number;
}

// Seven future-dated synthetic published events (> 2027-06-19) so oak-seed.v1 remains first on / and /explorar page 1,
// while enabling real multi-page navigation (total=13, pageSize=12 -> Página 1 de 2 / Página 2 de 2).
const E2E_PAGINATION_EXTRA_EVENTS: readonly E2ePaginationEventFixture[] = [
  {
    id: "40000000-0000-4000-8000-000000000101",
    modalityId: "50000000-0000-4000-8000-000000000101",
    priceTierId: "60000000-0000-4000-8000-000000000101",
    organizationId: ORG_TRAIL_ID,
    slug: "cross-pinares-cercedilla-verano",
    title: "Cross Pinares de Cercedilla",
    discipline: "trail",
    municipality: "Cercedilla",
    locationName: "Valle de la Fuenfría",
    startsAtUtc: "2027-07-04T07:30:00Z",
    registrationClosesAtUtc: "2027-07-01T21:59:59Z",
    modalityName: "Pinares 13K",
    distanceMeters: 13000,
    elevationGainMeters: 480,
    level: "MEDIO",
    timeLimitMinutes: 165,
    capacityLimit: 140,
    reservedCount: 38,
    amountCents: 2100,
    managementFeeCents: 150,
  },
  {
    id: "40000000-0000-4000-8000-000000000102",
    modalityId: "50000000-0000-4000-8000-000000000102",
    priceTierId: "60000000-0000-4000-8000-000000000102",
    organizationId: ORG_RUNNING_ID,
    slug: "carrera-dehesa-guadarrama",
    title: "Carrera Dehesa de Guadarrama",
    discipline: "running",
    municipality: "Guadarrama",
    locationName: "Parque de la Dehesa",
    startsAtUtc: "2027-07-18T08:00:00Z",
    registrationClosesAtUtc: "2027-07-15T21:59:59Z",
    modalityName: "8K Dehesa",
    distanceMeters: 8000,
    elevationGainMeters: 90,
    level: "INICIACION",
    timeLimitMinutes: 75,
    capacityLimit: 220,
    reservedCount: 54,
    amountCents: 1400,
    managementFeeCents: 100,
  },
  {
    id: "40000000-0000-4000-8000-000000000103",
    modalityId: "50000000-0000-4000-8000-000000000103",
    priceTierId: "60000000-0000-4000-8000-000000000103",
    organizationId: ORG_TRAIL_ID,
    slug: "senda-paular-rascafria",
    title: "Senda del Paular",
    discipline: "trail",
    municipality: "Rascafría",
    locationName: "Área del Puente del Perdón",
    startsAtUtc: "2027-08-01T07:00:00Z",
    registrationClosesAtUtc: "2027-07-29T21:59:59Z",
    modalityName: "Valle 24K",
    distanceMeters: 24000,
    elevationGainMeters: 820,
    level: "AVANZADO",
    timeLimitMinutes: 300,
    capacityLimit: 120,
    reservedCount: 41,
    amountCents: 2900,
    managementFeeCents: 200,
  },
  {
    id: "40000000-0000-4000-8000-000000000104",
    modalityId: "50000000-0000-4000-8000-000000000104",
    priceTierId: "60000000-0000-4000-8000-000000000104",
    organizationId: ORG_TRAIL_ID,
    slug: "ruta-hueco-soto-real",
    title: "Ruta Hueco de San Blas",
    discipline: "trail",
    municipality: "Soto del Real",
    locationName: "Parque del Río",
    startsAtUtc: "2027-08-15T07:30:00Z",
    registrationClosesAtUtc: "2027-08-12T21:59:59Z",
    modalityName: "Sendero 15K",
    distanceMeters: 15000,
    elevationGainMeters: 520,
    level: "MEDIO",
    timeLimitMinutes: 195,
    capacityLimit: 150,
    reservedCount: 47,
    amountCents: 2300,
    managementFeeCents: 150,
  },
  {
    id: "40000000-0000-4000-8000-000000000105",
    modalityId: "50000000-0000-4000-8000-000000000105",
    priceTierId: "60000000-0000-4000-8000-000000000105",
    organizationId: ORG_RUNNING_ID,
    slug: "popular-atalaya-torrelodones",
    title: "Popular Atalaya de Torrelodones",
    discipline: "running",
    municipality: "Torrelodones",
    locationName: "Avenida de la Atalaya",
    startsAtUtc: "2027-09-05T08:30:00Z",
    registrationClosesAtUtc: "2027-09-02T21:59:59Z",
    modalityName: "Urbana 10K",
    distanceMeters: 10000,
    elevationGainMeters: 120,
    level: "INICIACION",
    timeLimitMinutes: 85,
    capacityLimit: 240,
    reservedCount: 62,
    amountCents: 1600,
    managementFeeCents: 100,
  },
  {
    id: "40000000-0000-4000-8000-000000000106",
    modalityId: "50000000-0000-4000-8000-000000000106",
    priceTierId: "60000000-0000-4000-8000-000000000106",
    organizationId: ORG_TRAIL_ID,
    slug: "monte-silla-felipe-el-escorial",
    title: "Travesía Silla de Felipe II",
    discipline: "trail",
    municipality: "El Escorial",
    locationName: "Finca La Herrería",
    startsAtUtc: "2027-09-12T07:30:00Z",
    registrationClosesAtUtc: "2027-09-09T21:59:59Z",
    modalityName: "Bosque 29K",
    distanceMeters: 29000,
    elevationGainMeters: 1080,
    level: "AVANZADO",
    timeLimitMinutes: 345,
    capacityLimit: 110,
    reservedCount: 29,
    amountCents: 3200,
    managementFeeCents: 200,
  },
  {
    id: "40000000-0000-4000-8000-000000000107",
    modalityId: "50000000-0000-4000-8000-000000000107",
    priceTierId: "60000000-0000-4000-8000-000000000107",
    organizationId: ORG_RUNNING_ID,
    slug: "vuelta-monte-pilar-majadahonda",
    title: "Vuelta Monte del Pilar",
    discipline: "running",
    municipality: "Majadahonda",
    locationName: "Monte del Pilar",
    startsAtUtc: "2027-09-26T08:00:00Z",
    registrationClosesAtUtc: "2027-09-23T21:59:59Z",
    modalityName: "Pista 12K",
    distanceMeters: 12000,
    elevationGainMeters: 135,
    level: "MEDIO",
    timeLimitMinutes: 105,
    capacityLimit: 260,
    reservedCount: 73,
    amountCents: 1800,
    managementFeeCents: 100,
  },
];

async function seedE2ePaginationEvents(pglite: PGlite): Promise<void> {
  const seedTimestamp = "2026-11-18T22:00:00Z";
  const publishedAtUtc = "2026-11-01T00:00:00Z";

  await pglite.transaction(async (tx) => {
    for (const ev of E2E_PAGINATION_EXTRA_EVENTS) {
      const publicContactEmail = `${ev.slug}@oak-demo.invalid`;
      const privateOpsContactEmail = `ops-${ev.slug}@oak-demo.invalid`;
      const totalCents = ev.amountCents + ev.managementFeeCents;

      await tx.query(
        `INSERT INTO public.events (
           id, organization_id, slug, title, discipline, status, region, municipality,
           location_name, starts_at_utc, registration_closes_at_utc, timezone,
           regulation_summary, cancellation_policy_summary, public_contact_email,
           published_at_utc, created_at_utc, updated_at_utc
         )
         VALUES (
           $1::uuid, $2::uuid, $3, $4, $5, 'PUBLISHED', 'Comunidad de Madrid', $6,
           $7, $8, $9, 'Europe/Madrid',
           'Reglamento sintético E2E con uso de dorsal visible y respeto al entorno.',
           'Devolución íntegra hasta 14 días antes de la salida según política sintética.',
           $10, $11, $12, $12
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          ev.id,
          ev.organizationId,
          ev.slug,
          ev.title,
          ev.discipline,
          ev.municipality,
          ev.locationName,
          ev.startsAtUtc,
          ev.registrationClosesAtUtc,
          publicContactEmail,
          publishedAtUtc,
          seedTimestamp,
        ],
      );

      await tx.query(
        `INSERT INTO public.event_private_ops (
           event_id, organization_id, internal_notes, private_ops_contact_email,
           private_ops_phone, commercial_notes, updated_at_utc
         )
         VALUES (
           $1::uuid, $2::uuid, $3, $4, NULL, $5, $6
         )
         ON CONFLICT (event_id) DO NOTHING`,
        [
          ev.id,
          ev.organizationId,
          `Operativa interna sintética E2E para ${ev.title}.`,
          privateOpsContactEmail,
          "Suplemento E2E determinista para validar paginación > 12 retos.",
          seedTimestamp,
        ],
      );

      await tx.query(
        `INSERT INTO public.event_modalities (
           id, event_id, name, distance_meters, elevation_gain_meters, level,
           time_limit_minutes, capacity_limit, reserved_count, created_at_utc, updated_at_utc
         )
         VALUES (
           $1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $10
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          ev.modalityId,
          ev.id,
          ev.modalityName,
          ev.distanceMeters,
          ev.elevationGainMeters,
          ev.level,
          ev.timeLimitMinutes,
          ev.capacityLimit,
          ev.reservedCount,
          seedTimestamp,
        ],
      );

      await tx.query(
        `INSERT INTO public.price_tiers (
           id, event_modality_id, label, amount_cents, management_fee_cents,
           total_cents, currency, valid_from_utc, valid_until_utc, max_quantity,
           created_at_utc, updated_at_utc
         )
         VALUES (
           $1::uuid, $2::uuid, 'General', $3, $4, $5, 'EUR', $6, $7, $8, $9, $9
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          ev.priceTierId,
          ev.modalityId,
          ev.amountCents,
          ev.managementFeeCents,
          totalCents,
          publishedAtUtc,
          ev.registrationClosesAtUtc,
          ev.capacityLimit,
          seedTimestamp,
        ],
      );
    }
  });
}

export interface StartLocalE2eStackOptions {
  /**
   * When true, generates an ephemeral runtime STRIPE_WEBHOOK_SECRET and sets
   * MIGRATION_DATABASE_URL pointing exclusively to the loopback PGlite wire bridge
   * so POST /api/webhooks/stripe executes real HMAC verification and atomic DB writes.
   * Defaults to false so specs validating fail-closed 503 behavior stay unchanged.
   */
  readonly enableSyntheticStripeWebhook?: boolean;
}

export interface LocalE2eStack {
  readonly baseUrl: string;
  readonly appPort: number;
  readonly gotrueUrl: string;
  readonly pgPort: number;
  readonly verifiedEmail: string;
  readonly verifiedPassword: string;
  readonly secondAthleteId: string;
  readonly secondAthleteEmail: string;
  readonly secondAthletePassword: string;
  readonly adminId: string;
  readonly adminEmail: string;
  readonly adminPassword: string;
  readonly stripeWebhookSecret: string | null;
  stop(): Promise<void>;
}

interface SyntheticAuthUser {
  readonly id: string;
  readonly email: string;
  readonly password: string;
  readonly emailConfirmedAt: string | null;
  readonly mfaEnabled?: boolean;
}

interface SyntheticSessionRecord {
  readonly accessToken: string;
  readonly userId: string;
}

function buildLoopbackHttpUrl(port: number): string {
  const url = new URL("http://127.0.0.1");
  url.port = String(port);
  return url.origin;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not resolve free loopback port.")));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve(port);
        }
      });
    });
  });
}

function buildPgStartupResponse(): Buffer {
  const authOk = Buffer.alloc(9);
  authOk.write("R", 0, "ascii");
  authOk.writeInt32BE(8, 1);
  authOk.writeInt32BE(0, 5);

  const makeParam = (key: string, value: string): Buffer => {
    const keyBuf = Buffer.from(`${key}\0`, "utf8");
    const valBuf = Buffer.from(`${value}\0`, "utf8");
    const len = 4 + keyBuf.length + valBuf.length;
    const header = Buffer.alloc(5);
    header.write("S", 0, "ascii");
    header.writeInt32BE(len, 1);
    return Buffer.concat([header, keyBuf, valBuf]);
  };

  const backendKey = Buffer.alloc(13);
  backendKey.write("K", 0, "ascii");
  backendKey.writeInt32BE(12, 1);
  backendKey.writeInt32BE(1, 5);
  backendKey.writeInt32BE(1, 9);

  const ready = Buffer.alloc(6);
  ready.write("Z", 0, "ascii");
  ready.writeInt32BE(5, 1);
  ready.write("I", 5, "ascii");

  return Buffer.concat([
    authOk,
    makeParam("server_version", "18.6"),
    makeParam("client_encoding", "UTF8"),
    makeParam("standard_conforming_strings", "on"),
    makeParam("DateStyle", "ISO, MDY"),
    makeParam("TimeZone", "UTC"),
    backendKey,
    ready,
  ]);
}

function extractLastReadyStatus(bytes: Uint8Array): string | null {
  let offset = 0;
  let lastStatus: string | null = null;
  while (offset + 5 <= bytes.length) {
    const type = bytes.at(offset) ?? 0;
    const length =
      ((bytes.at(offset + 1) ?? 0) << 24) |
      ((bytes.at(offset + 2) ?? 0) << 16) |
      ((bytes.at(offset + 3) ?? 0) << 8) |
      (bytes.at(offset + 4) ?? 0);
    if (length < 4 || offset + 1 + length > bytes.length) {
      break;
    }
    if (type === 0x5a && length === 5) {
      lastStatus = String.fromCharCode(bytes.at(offset + 5) ?? 0);
    }
    offset += 1 + length;
  }
  return lastStatus;
}

async function startPgliteWireServer(): Promise<{
  readonly port: number;
  close(): Promise<void>;
}> {
  const pglite = new PGlite();
  await pglite.waitReady;

  const executor = createPgliteDbExecutor(pglite as never);
  const handle: EphemeralPgHandle = {
    mode: "pglite-dev",
    executor,
    async execSql(sql: string) {
      await pglite.exec(sql);
    },
    async runSqlInTransaction(sql, afterSql) {
      await pglite.transaction(async (pgTx) => {
        await pgTx.exec(sql);
        if (afterSql) {
          await afterSql({
            async query(text, params) {
              const res = await pgTx.query(text, params ? [...params] : undefined);
              return {
                rows: res.rows as never,
                rowCount: res.affectedRows ?? res.rows.length,
              };
            },
          });
        }
      });
    },
  };

  await applyMigrations(handle);
  await seedDeterministicDataset({
    executor,
    datasetPath: DEFAULT_SEED_DATASET_PATH,
    rawEnv: {
      APP_ENV: "test",
      DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/oak_test",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-e2e",
      OAK_ENABLE_LIVE_PAYMENTS: "false",
      OAK_ALLOW_DEMO_SEED: "true",
    },
  });
  await seedE2ePaginationEvents(pglite);
  await pglite.query(
    `INSERT INTO public.users
       (id, email, platform_role, mfa_enabled, email_verified_at_utc, last_auth_at_utc, created_at_utc, updated_at_utc)
     VALUES
       ($1::uuid, $2, 'ATHLETE', false, NOW(), NULL, NOW(), NOW()),
       ($3::uuid, $4, 'ATHLETE', false, NOW(), NULL, NOW(), NOW()),
       ($5::uuid, $6, 'ADMIN', true, NOW(), NULL, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [
      E2E_VERIFIED_ATHLETE_ID,
      E2E_VERIFIED_ATHLETE_EMAIL,
      E2E_SECOND_ATHLETE_ID,
      E2E_SECOND_ATHLETE_EMAIL,
      E2E_ADMIN_ID,
      E2E_ADMIN_EMAIL,
    ],
  );

  interface SocketState {
    readonly socket: net.Socket;
    startupDone: boolean;
    pending: Buffer;
    closed: boolean;
  }

  let txOwner: SocketState | null = null;
  let pumping = false;
  const socketStates = new Map<net.Socket, SocketState>();
  const startupResponse = buildPgStartupResponse();

  const tryReadNextFrame = (
    state: SocketState,
  ):
    | { readonly kind: "none" }
    | { readonly kind: "ssl" }
    | { readonly kind: "startup" }
    | { readonly kind: "terminate" }
    | { readonly kind: "pg"; readonly frame: Buffer } => {
    if (!state.startupDone) {
      if (state.pending.length < 8) {
        return { kind: "none" };
      }
      const msgLen = state.pending.readInt32BE(0);
      if (state.pending.length < msgLen) {
        return { kind: "none" };
      }
      const protocolCode = state.pending.readInt32BE(4);
      state.pending = state.pending.subarray(msgLen);
      if (protocolCode === 80877103) {
        return { kind: "ssl" };
      }
      state.startupDone = true;
      return { kind: "startup" };
    }

    if (state.pending.length < 5) {
      return { kind: "none" };
    }
    const msgType = state.pending.subarray(0, 1).toString("ascii");
    const msgLen = state.pending.readInt32BE(1);
    const totalLen = 1 + msgLen;
    if (state.pending.length < totalLen) {
      return { kind: "none" };
    }
    const frame = Buffer.from(state.pending.subarray(0, totalLen));
    state.pending = state.pending.subarray(totalLen);
    if (msgType === "X") {
      return { kind: "terminate" };
    }
    return { kind: "pg", frame };
  };

  const pump = async (): Promise<void> => {
    if (pumping) {
      return;
    }
    pumping = true;
    try {
      while (true) {
        // First handle startup / SSL / terminate frames for any socket (non-transactional).
        let progressed = false;
        for (const state of socketStates.values()) {
          if (state.closed || state.startupDone) {
            continue;
          }
          const next = tryReadNextFrame(state);
          if (next.kind === "ssl") {
            state.socket.write(Buffer.from("N", "ascii"));
            progressed = true;
          } else if (next.kind === "startup") {
            state.socket.write(startupResponse);
            progressed = true;
          }
        }
        if (progressed) {
          continue;
        }

        // Clean up disconnected owner cleanly.
        if (txOwner && txOwner.closed) {
          txOwner = null;
          if (pglite.isInTransaction()) {
            await pglite.exec("ROLLBACK").catch(() => undefined);
          }
        }

        // Select the next socket allowed to send a PostgreSQL protocol frame.
        let candidate: SocketState | null = null;
        if (txOwner) {
          if (txOwner.pending.length >= 5) {
            candidate = txOwner;
          }
        } else {
          for (const state of socketStates.values()) {
            if (!state.closed && state.startupDone && state.pending.length >= 5) {
              candidate = state;
              break;
            }
          }
        }

        if (!candidate) {
          return;
        }

        const next = tryReadNextFrame(candidate);
        if (next.kind === "none") {
          return;
        }
        if (next.kind === "terminate") {
          candidate.closed = true;
          if (txOwner === candidate) {
            txOwner = null;
            if (pglite.isInTransaction()) {
              await pglite.exec("ROLLBACK").catch(() => undefined);
            }
          }
          candidate.socket.end();
          continue;
        }
        if (next.kind !== "pg") {
          continue;
        }

        txOwner = candidate;
        try {
          const responseBytes = await pglite.execProtocolRaw(next.frame);
          if (!candidate.socket.destroyed && responseBytes.byteLength > 0) {
            candidate.socket.write(responseBytes);
          }
          const readyStatus = extractLastReadyStatus(responseBytes);
          if (readyStatus === "I" && !pglite.isInTransaction()) {
            txOwner = null;
          }
        } catch (err) {
          process.stderr.write(
            `[E2E_PG_BRIDGE] Error processing frame: ${err instanceof Error ? err.message : String(err)}\n`,
          );
          if (pglite.isInTransaction()) {
            await pglite.exec("ROLLBACK").catch(() => undefined);
          }
          txOwner = null;
          candidate.closed = true;
          if (!candidate.socket.destroyed) {
            candidate.socket.destroy();
          }
        }
      }
    } finally {
      pumping = false;
    }
  };

  const server = net.createServer((socket) => {
    const state: SocketState = {
      socket,
      startupDone: false,
      pending: Buffer.alloc(0),
      closed: false,
    };
    socketStates.set(socket, state);

    socket.on("data", (chunk: Buffer) => {
      state.pending = Buffer.concat([state.pending, chunk]);
      void pump();
    });

    socket.on("close", () => {
      state.closed = true;
      socketStates.delete(socket);
      void pump();
    });

    socket.on("error", () => {
      state.closed = true;
      socketStates.delete(socket);
      void pump();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine PGlite wire bridge port.");
  }

  return {
    port: address.port,
    async close(): Promise<void> {
      for (const state of socketStates.values()) {
        state.closed = true;
        state.socket.destroy();
      }
      socketStates.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pglite.close();
    },
  };
}

function createSyntheticJwt(user: SyntheticAuthUser, hmacSecret: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      aud: "authenticated",
      role: "authenticated",
      aal: user.mfaEnabled ? "aal2" : "aal1",
      amr: user.mfaEnabled
        ? [
            { method: "password", timestamp: nowSec },
            { method: "totp", timestamp: nowSec },
          ]
        : [{ method: "password", timestamp: nowSec }],
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", hmacSecret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${sig}`;
}

function toGoTrueUserPayload(user: SyntheticAuthUser) {
  return {
    id: user.id,
    aud: "authenticated",
    role: "authenticated",
    email: user.email,
    email_confirmed_at: user.emailConfirmedAt,
    phone: "",
    confirmed_at: user.emailConfirmedAt,
    last_sign_in_at: user.emailConfirmedAt,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [
      {
        identity_id: user.id,
        id: user.id,
        user_id: user.id,
        provider: "email",
      },
    ],
    created_at: "2026-12-20T09:00:00Z",
    updated_at: "2026-12-20T09:00:00Z",
  };
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw.trim().length === 0) {
    return {};
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

function writeJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(text);
}

interface GoTrueSeedPasswords {
  readonly athletePassword: string;
  readonly secondAthletePassword: string;
  readonly adminPassword: string;
}

async function startGoTrueEmulator(passwords: GoTrueSeedPasswords): Promise<{
  readonly url: string;
  close(): Promise<void>;
}> {
  const hmacSecret = crypto.randomBytes(24).toString("hex");
  const seedUsers: readonly SyntheticAuthUser[] = [
    {
      id: E2E_VERIFIED_ATHLETE_ID,
      email: E2E_VERIFIED_ATHLETE_EMAIL,
      password: passwords.athletePassword,
      emailConfirmedAt: "2026-12-20T09:00:00Z",
      mfaEnabled: false,
    },
    {
      id: E2E_SECOND_ATHLETE_ID,
      email: E2E_SECOND_ATHLETE_EMAIL,
      password: passwords.secondAthletePassword,
      emailConfirmedAt: "2026-12-20T09:00:00Z",
      mfaEnabled: false,
    },
    {
      id: E2E_ADMIN_ID,
      email: E2E_ADMIN_EMAIL,
      password: passwords.adminPassword,
      emailConfirmedAt: "2026-12-20T09:00:00Z",
      mfaEnabled: true,
    },
  ];
  const usersByEmail = new Map<string, SyntheticAuthUser>(
    seedUsers.map((user) => [user.email, user]),
  );
  const usersById = new Map<string, SyntheticAuthUser>(seedUsers.map((user) => [user.id, user]));
  const sessions = new Map<string, SyntheticSessionRecord>();

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = (req.method ?? "GET").toUpperCase();

      if (method === "POST" && reqUrl.pathname === "/auth/v1/token") {
        const grantType = reqUrl.searchParams.get("grant_type");
        if (grantType !== "password") {
          writeJson(res, 400, { error: "unsupported_grant_type" });
          return;
        }
        const body = await readJsonBody(req);
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        const user = usersByEmail.get(email);
        if (!user || user.password !== password) {
          writeJson(res, 400, {
            code: "invalid_credentials",
            error: "invalid_grant",
            error_description: "Invalid login credentials",
            msg: "Invalid login credentials",
          });
          return;
        }
        const nowSec = Math.floor(Date.now() / 1000);
        const accessToken = createSyntheticJwt(user, hmacSecret);
        const refreshToken = `ref_${crypto.randomBytes(16).toString("hex")}`;
        sessions.set(accessToken, { accessToken, userId: user.id });
        writeJson(res, 200, {
          access_token: accessToken,
          token_type: "bearer",
          expires_in: 3600,
          expires_at: nowSec + 3600,
          refresh_token: refreshToken,
          user: toGoTrueUserPayload(user),
        });
        return;
      }

      if (method === "POST" && reqUrl.pathname === "/auth/v1/signup") {
        const body = await readJsonBody(req);
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
        const password = typeof body.password === "string" ? body.password : "";
        if (usersByEmail.has(email)) {
          writeJson(res, 200, {
            id: crypto.randomUUID(),
            aud: "authenticated",
            role: "authenticated",
            email,
            identities: [],
            created_at: new Date().toISOString(),
          });
          return;
        }
        const newUser: SyntheticAuthUser = {
          id: crypto.randomUUID(),
          email,
          password,
          emailConfirmedAt: null,
        };
        usersByEmail.set(email, newUser);
        usersById.set(newUser.id, newUser);
        writeJson(res, 200, {
          ...toGoTrueUserPayload(newUser),
          email_confirmed_at: null,
          confirmed_at: null,
        });
        return;
      }

      if (method === "POST" && reqUrl.pathname === "/auth/v1/recover") {
        await readJsonBody(req);
        writeJson(res, 200, {});
        return;
      }

      if (method === "GET" && reqUrl.pathname === "/auth/v1/user") {
        const authHeader = req.headers.authorization ?? "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        const session = sessions.get(token);
        const user = session ? usersById.get(session.userId) : undefined;
        if (!user) {
          writeJson(res, 401, { code: "bad_jwt", msg: "Invalid token" });
          return;
        }
        writeJson(res, 200, toGoTrueUserPayload(user));
        return;
      }

      if (method === "POST" && reqUrl.pathname === "/auth/v1/logout") {
        const authHeader = req.headers.authorization ?? "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
        sessions.delete(token);
        res.writeHead(204);
        res.end();
        return;
      }

      writeJson(res, 404, { error: "not_found" });
    } catch (error) {
      writeJson(res, 500, {
        error: "emulator_error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not determine GoTrue emulator port.");
  }

  return {
    url: buildLoopbackHttpUrl(address.port),
    async close(): Promise<void> {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function waitForHealth(baseUrl: string, child: ChildProcess, logs: string[]): Promise<void> {
  const deadline = Date.now() + 30_000;
  let lastError = "not yet attempted";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Next.js server exited prematurely with code ${String(child.exitCode)}.\n${logs.join("")}`,
      );
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.status === 200) {
        return;
      }
      lastError = `HTTP ${String(response.status)}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health (${lastError}).\n${logs.join("")}`);
}

export async function startLocalE2eStack(
  options: StartLocalE2eStackOptions = {},
): Promise<LocalE2eStack> {
  const repoRoot = process.cwd();
  const buildIdPath = path.resolve(repoRoot, ".next", "BUILD_ID");
  if (!fs.existsSync(buildIdPath)) {
    throw new Error("Missing .next/BUILD_ID. Run 'corepack pnpm run build' before E2E suites.");
  }

  const nextBinPath = path.resolve(repoRoot, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(nextBinPath)) {
    throw new Error("Missing node_modules/next/dist/bin/next.");
  }

  const ephemeralPassphrase = crypto.randomBytes(16).toString("hex");
  const secondAthletePassword = crypto.randomBytes(16).toString("hex");
  const adminPassword = crypto.randomBytes(16).toString("hex");
  const stripeWebhookSecret = options.enableSyntheticStripeWebhook
    ? ["whsec", "test", "e2e", crypto.randomBytes(12).toString("hex")].join("_")
    : null;
  const pgServer = await startPgliteWireServer();
  const gotrue = await startGoTrueEmulator({
    athletePassword: ephemeralPassphrase,
    secondAthletePassword,
    adminPassword,
  });
  const appPort = await getFreePort();
  const baseUrl = buildLoopbackHttpUrl(appPort);
  const loopbackDbUrl = `postgresql://postgres@127.0.0.1:${String(pgServer.port)}/oak_test`;
  const serverLogs: string[] = [];

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
    APP_ENV: "test",
    NEXT_PUBLIC_APP_URL: baseUrl,
    DATABASE_URL: loopbackDbUrl,
    NEXT_PUBLIC_SUPABASE_URL: gotrue.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-e2e",
    OAK_ENABLE_LIVE_PAYMENTS: "false",
    OAK_ALLOW_DEMO_SEED: "false",
    OAK_EMAIL_FROM: "avisos@test.oak.invalid",
    SENTRY_DSN: "",
    SENTRY_AUTH_TOKEN: "",
    NEXT_TELEMETRY_DISABLED: "1",
    RESEND_API_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    STRIPE_SECRET_KEY: "",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "",
    STRIPE_WEBHOOK_SECRET: stripeWebhookSecret ?? "",
    MIGRATION_DATABASE_URL: stripeWebhookSecret ? loopbackDbUrl : "",
  };

  const child = spawn(
    process.execPath,
    [nextBinPath, "start", "-H", "127.0.0.1", "-p", String(appPort)],
    {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: childEnv,
    },
  );

  child.stdout.on("data", (chunk: Buffer) => {
    if (serverLogs.length < 200) {
      serverLogs.push(chunk.toString("utf8"));
    }
  });
  child.stderr.on("data", (chunk: Buffer) => {
    if (serverLogs.length < 200) {
      serverLogs.push(chunk.toString("utf8"));
    }
  });

  const stop = async (): Promise<void> => {
    if (child.exitCode === null && !child.killed) {
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          if (child.exitCode === null) {
            child.kill("SIGKILL");
          }
          resolve();
        }, 5000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await gotrue.close();
    await pgServer.close();
  };

  try {
    await waitForHealth(baseUrl, child, serverLogs);
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    baseUrl,
    appPort,
    gotrueUrl: gotrue.url,
    pgPort: pgServer.port,
    verifiedEmail: E2E_VERIFIED_ATHLETE_EMAIL,
    verifiedPassword: ephemeralPassphrase,
    secondAthleteId: E2E_SECOND_ATHLETE_ID,
    secondAthleteEmail: E2E_SECOND_ATHLETE_EMAIL,
    secondAthletePassword,
    adminId: E2E_ADMIN_ID,
    adminEmail: E2E_ADMIN_EMAIL,
    adminPassword,
    stripeWebhookSecret,
    stop,
  };
}
