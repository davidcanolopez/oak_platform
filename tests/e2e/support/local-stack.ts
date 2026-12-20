import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { applyMigrations, type EphemeralPgHandle } from "../../../scripts/db/with-ephemeral-pg";
import { createPgliteDbExecutor } from "../../../src/shared/infrastructure/db/pool";

export const E2E_VERIFIED_ATHLETE_ID = "20000000-0000-4000-8000-000000000010";
export const E2E_VERIFIED_ATHLETE_EMAIL = "atleta-e2e@test.oak.invalid";
export const E2E_SAMPLE_EVENT_ID = "40000000-0000-4000-8000-000000000001";

export interface LocalE2eStack {
  readonly baseUrl: string;
  readonly appPort: number;
  readonly gotrueUrl: string;
  readonly pgPort: number;
  readonly verifiedEmail: string;
  readonly verifiedPassword: string;
  stop(): Promise<void>;
}

interface SyntheticAuthUser {
  readonly id: string;
  readonly email: string;
  readonly password: string;
  readonly emailConfirmedAt: string | null;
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
  await pglite.query(
    `INSERT INTO public.users
       (id, email, platform_role, mfa_enabled, email_verified_at_utc, last_auth_at_utc, created_at_utc, updated_at_utc)
     VALUES
       ($1::uuid, $2, 'ATHLETE', false, NOW(), NULL, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [E2E_VERIFIED_ATHLETE_ID, E2E_VERIFIED_ATHLETE_EMAIL],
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
      aal: "aal1",
      amr: [{ method: "password", timestamp: nowSec }],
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

async function startGoTrueEmulator(verifiedPassword: string): Promise<{
  readonly url: string;
  close(): Promise<void>;
}> {
  const hmacSecret = crypto.randomBytes(24).toString("hex");
  const usersByEmail = new Map<string, SyntheticAuthUser>([
    [
      E2E_VERIFIED_ATHLETE_EMAIL,
      {
        id: E2E_VERIFIED_ATHLETE_ID,
        email: E2E_VERIFIED_ATHLETE_EMAIL,
        password: verifiedPassword,
        emailConfirmedAt: "2026-12-20T09:00:00Z",
      },
    ],
  ]);
  const usersById = new Map<string, SyntheticAuthUser>([
    [E2E_VERIFIED_ATHLETE_ID, usersByEmail.get(E2E_VERIFIED_ATHLETE_EMAIL)!],
  ]);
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

export async function startLocalE2eStack(): Promise<LocalE2eStack> {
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
  const pgServer = await startPgliteWireServer();
  const gotrue = await startGoTrueEmulator(ephemeralPassphrase);
  const appPort = await getFreePort();
  const baseUrl = buildLoopbackHttpUrl(appPort);
  const serverLogs: string[] = [];

  const child = spawn(
    process.execPath,
    [nextBinPath, "start", "-H", "127.0.0.1", "-p", String(appPort)],
    {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: {
        ...process.env,
        NODE_ENV: "production",
        APP_ENV: "test",
        NEXT_PUBLIC_APP_URL: baseUrl,
        DATABASE_URL: `postgresql://postgres@127.0.0.1:${String(pgServer.port)}/oak_test`,
        NEXT_PUBLIC_SUPABASE_URL: gotrue.url,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-e2e",
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        OAK_ALLOW_DEMO_SEED: "false",
        OAK_EMAIL_FROM: "avisos@test.oak.invalid",
        SENTRY_DSN: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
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
    stop,
  };
}
