import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { PGlite } from "@electric-sql/pglite";
import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_SEED_DATASET_PATH, seedDeterministicDataset } from "../../scripts/db/seed";
import { applyMigrations, type EphemeralPgHandle } from "../../scripts/db/with-ephemeral-pg";
import { createPgliteDbExecutor } from "../../src/shared/infrastructure/db/pool";

const EVIDENCE_DIR =
  process.env.OAK_UPDATE_EVIDENCE === "1"
    ? path.resolve(process.cwd(), "docs", "evidence", "W05", "P5-MNT-COM-UI")
    : path.resolve(process.cwd(), "reports", "e2e", "pro-communications-evidence");

const ORG_1_PUBLISHED_ID = "40000000-0000-4000-8000-000000000001";
const ORG_1_DRAFT_ID = "40000000-0000-4000-8000-000000000004";
const ORG_2_PUBLISHED_ID = "40000000-0000-4000-8000-000000000007";
const ORG_2_DRAFT_ID = "40000000-0000-4000-8000-000000000010";

const USERS = [
  { id: "20000000-0000-4000-8000-000000000002", email: "atleta.nuevo@oak-demo.invalid" },
  { id: "20000000-0000-4000-8000-000000000003", email: "org1.gestor@oak-demo.invalid" },
  { id: "20000000-0000-4000-8000-000000000007", email: "org2.lector@oak-demo.invalid" },
  { id: "20000000-0000-4000-8000-000000000008", email: "admin.soporte@oak-demo.invalid" },
] as const;

const REFERENCE_VIEWPORTS = [
  { id: "VP-01", name: "mobile-320", width: 320, height: 568 },
  { id: "VP-02", name: "mobile-390", width: 390, height: 844 },
  { id: "VP-03", name: "tablet-768", width: 768, height: 1024 },
  { id: "VP-04", name: "desktop-1200", width: 1200, height: 800 },
  { id: "VP-05", name: "desktop-1440", width: 1440, height: 900 },
] as const;

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface CommsStack {
  readonly baseUrl: string;
  readonly password: string;
  stop(): Promise<void>;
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
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("No loopback port")));
        return;
      }
      server.close((err) => (err ? reject(err) : resolve(addr.port)));
    });
  });
}

function buildPgStartupResponse(): Buffer {
  const authOk = Buffer.alloc(9);
  authOk.write("R", 0, "ascii");
  authOk.writeInt32BE(8, 1);
  const makeParam = (k: string, v: string): Buffer => {
    const kb = Buffer.from(`${k}\0`, "utf8");
    const vb = Buffer.from(`${v}\0`, "utf8");
    const h = Buffer.alloc(5);
    h.write("S", 0, "ascii");
    h.writeInt32BE(4 + kb.length + vb.length, 1);
    return Buffer.concat([h, kb, vb]);
  };
  const bk = Buffer.alloc(13);
  bk.write("K", 0, "ascii");
  bk.writeInt32BE(12, 1);
  bk.writeInt32BE(1, 5);
  bk.writeInt32BE(1, 9);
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
    bk,
    ready,
  ]);
}

function extractLastReadyStatus(bytes: Uint8Array): string | null {
  let offset = 0;
  let last: string | null = null;
  while (offset + 5 <= bytes.length) {
    const type = bytes.at(offset) ?? 0;
    const len =
      ((bytes.at(offset + 1) ?? 0) << 24) |
      ((bytes.at(offset + 2) ?? 0) << 16) |
      ((bytes.at(offset + 3) ?? 0) << 8) |
      (bytes.at(offset + 4) ?? 0);
    if (len < 4 || offset + 1 + len > bytes.length) break;
    if (type === 0x5a && len === 5) last = String.fromCharCode(bytes.at(offset + 5) ?? 0);
    offset += 1 + len;
  }
  return last;
}

async function startSeededPgliteServer(): Promise<{
  readonly port: number;
  close(): Promise<void>;
}> {
  const pglite = new PGlite();
  await pglite.waitReady;
  const executor = createPgliteDbExecutor(pglite as never);
  const handle: EphemeralPgHandle = {
    mode: "pglite-dev",
    executor,
    execSql: (sql) => pglite.exec(sql).then(() => undefined),
    async runSqlInTransaction(sql, afterSql) {
      await pglite.transaction(async (pgTx) => {
        await pgTx.exec(sql);
        if (afterSql) {
          await afterSql({
            async query(text, params) {
              const res = await pgTx.query(text, params ? [...params] : undefined);
              return { rows: res.rows as never, rowCount: res.affectedRows ?? res.rows.length };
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

  interface SockState {
    readonly socket: net.Socket;
    startupDone: boolean;
    pending: Buffer;
    closed: boolean;
  }
  let txOwner: SockState | null = null;
  let pumping = false;
  const states = new Map<net.Socket, SockState>();
  const startupRes = buildPgStartupResponse();

  const tryRead = (s: SockState) => {
    if (!s.startupDone) {
      if (s.pending.length < 8) return { kind: "none" as const };
      const len = s.pending.readInt32BE(0);
      if (s.pending.length < len) return { kind: "none" as const };
      const code = s.pending.readInt32BE(4);
      s.pending = s.pending.subarray(len);
      if (code === 80877103) return { kind: "ssl" as const };
      s.startupDone = true;
      return { kind: "startup" as const };
    }
    if (s.pending.length < 5) return { kind: "none" as const };
    const t = s.pending.subarray(0, 1).toString("ascii");
    const total = 1 + s.pending.readInt32BE(1);
    if (s.pending.length < total) return { kind: "none" as const };
    const frame = Buffer.from(s.pending.subarray(0, total));
    s.pending = s.pending.subarray(total);
    return t === "X" ? { kind: "terminate" as const } : { kind: "pg" as const, frame };
  };

  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      while (true) {
        let progressed = false;
        for (const s of states.values()) {
          if (s.closed || s.startupDone) continue;
          const n = tryRead(s);
          if (n.kind === "ssl") {
            s.socket.write(Buffer.from("N", "ascii"));
            progressed = true;
          } else if (n.kind === "startup") {
            s.socket.write(startupRes);
            progressed = true;
          }
        }
        if (progressed) continue;
        if (txOwner && txOwner.closed) {
          txOwner = null;
          if (pglite.isInTransaction()) await pglite.exec("ROLLBACK").catch(() => undefined);
        }
        let cand: SockState | null = null;
        if (txOwner) {
          if (txOwner.pending.length >= 5) cand = txOwner;
        } else {
          for (const s of states.values()) {
            if (!s.closed && s.startupDone && s.pending.length >= 5) {
              cand = s;
              break;
            }
          }
        }
        if (!cand) return;
        const n = tryRead(cand);
        if (n.kind === "none") return;
        if (n.kind === "terminate") {
          cand.closed = true;
          if (txOwner === cand) {
            txOwner = null;
            if (pglite.isInTransaction()) await pglite.exec("ROLLBACK").catch(() => undefined);
          }
          cand.socket.end();
          continue;
        }
        if (n.kind !== "pg") continue;
        txOwner = cand;
        try {
          const out = await pglite.execProtocolRaw(n.frame);
          if (!cand.socket.destroyed && out.byteLength > 0) cand.socket.write(out);
          if (extractLastReadyStatus(out) === "I" && !pglite.isInTransaction()) txOwner = null;
        } catch {
          if (pglite.isInTransaction()) await pglite.exec("ROLLBACK").catch(() => undefined);
          txOwner = null;
          cand.closed = true;
          if (!cand.socket.destroyed) cand.socket.destroy();
        }
      }
    } finally {
      pumping = false;
    }
  };

  const server = net.createServer((socket) => {
    const state: SockState = {
      socket,
      startupDone: false,
      pending: Buffer.alloc(0),
      closed: false,
    };
    states.set(socket, state);
    socket.on("data", (chunk: Buffer) => {
      state.pending = Buffer.concat([state.pending, chunk]);
      void pump();
    });
    socket.on("close", () => {
      state.closed = true;
      states.delete(socket);
      void pump();
    });
    socket.on("error", () => {
      state.closed = true;
      states.delete(socket);
      void pump();
    });
  });

  await new Promise<void>((res, rej) => {
    server.once("error", rej);
    server.listen(0, "127.0.0.1", () => res());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("No pg port");
  return {
    port: addr.port,
    async close() {
      for (const s of states.values()) {
        s.closed = true;
        s.socket.destroy();
      }
      states.clear();
      await new Promise<void>((r) => server.close(() => r()));
      await pglite.close();
    },
  };
}

async function startMultiUserGoTrue(
  password: string,
): Promise<{ readonly url: string; close(): Promise<void> }> {
  const secret = crypto.randomBytes(24).toString("hex");
  const byEmail = new Map<string, { id: string; email: string }>(USERS.map((u) => [u.email, u]));
  const byId = new Map<string, { id: string; email: string }>(USERS.map((u) => [u.id, u]));
  const sessions = new Map<string, string>();

  const toUser = (u: { id: string; email: string }) => ({
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: "2026-12-20T09:00:00Z",
    confirmed_at: "2026-12-20T09:00:00Z",
    last_sign_in_at: "2026-12-20T09:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    identities: [{ identity_id: u.id, id: u.id, user_id: u.id, provider: "email" }],
    created_at: "2026-12-20T09:00:00Z",
    updated_at: "2026-12-20T09:00:00Z",
  });

  const makeJwt = (u: { id: string; email: string }) => {
    const now = Math.floor(Date.now() / 1000);
    const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const p = Buffer.from(
      JSON.stringify({
        sub: u.id,
        email: u.email,
        aud: "authenticated",
        role: "authenticated",
        aal: "aal1",
        amr: [{ method: "password", timestamp: now }],
        iat: now,
        exp: now + 3600,
      }),
    ).toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url");
    return `${h}.${p}.${sig}`;
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    const method = (req.method ?? "GET").toUpperCase();
    const write = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (method === "POST" && u.pathname === "/auth/v1/token") {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<
        string,
        unknown
      >;
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const user = byEmail.get(email);
      if (!user || body.password !== password) {
        write(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
        return;
      }
      const token = makeJwt(user);
      sessions.set(token, user.id);
      write(200, {
        access_token: token,
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: `ref_${crypto.randomBytes(16).toString("hex")}`,
        user: toUser(user),
      });
      return;
    }
    if (method === "GET" && u.pathname === "/auth/v1/user") {
      const tok = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
      const uid = sessions.get(tok);
      const user = uid ? byId.get(uid) : undefined;
      if (!user) {
        write(401, { code: "bad_jwt", msg: "Invalid token" });
        return;
      }
      write(200, toUser(user));
      return;
    }
    if (method === "POST" && u.pathname === "/auth/v1/logout") {
      const tok = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
      sessions.delete(tok);
      res.writeHead(204);
      res.end();
      return;
    }
    write(404, { error: "not_found" });
  });

  await new Promise<void>((res, rej) => {
    server.once("error", rej);
    server.listen(0, "127.0.0.1", () => res());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("No gotrue port");
  return {
    url: buildLoopbackHttpUrl(addr.port),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

async function startCommsStack(): Promise<CommsStack> {
  const nextBin = path.resolve(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(path.resolve(process.cwd(), ".next", "BUILD_ID"))) {
    throw new Error("Missing .next/BUILD_ID. Run build before E2E.");
  }
  const password = crypto.randomBytes(16).toString("hex");
  const pg = await startSeededPgliteServer();
  const gotrue = await startMultiUserGoTrue(password);
  const appPort = await getFreePort();
  const baseUrl = buildLoopbackHttpUrl(appPort);
  const logs: string[] = [];
  const child: ChildProcess = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(appPort)],
    {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: {
        ...process.env,
        NODE_ENV: "production",
        APP_ENV: "test",
        NEXT_PUBLIC_APP_URL: baseUrl,
        DATABASE_URL: `postgresql://postgres@127.0.0.1:${String(pg.port)}/oak_test`,
        MIGRATION_DATABASE_URL: `postgresql://postgres@127.0.0.1:${String(pg.port)}/oak_test`,
        NEXT_PUBLIC_SUPABASE_URL: gotrue.url,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-e2e",
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        OAK_ALLOW_DEMO_SEED: "false",
        RESEND_API_KEY: "",
        OAK_EMAIL_FROM: "avisos@test.oak.invalid",
        SENTRY_DSN: "",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  child.stdout?.on("data", (c: Buffer) => logs.length < 200 && logs.push(c.toString("utf8")));
  child.stderr?.on("data", (c: Buffer) => logs.length < 200 && logs.push(c.toString("utf8")));
  const stop = async () => {
    if (child.exitCode === null && !child.killed) {
      child.kill("SIGTERM");
      await new Promise<void>((r) => {
        const t = setTimeout(() => {
          if (child.exitCode === null) child.kill("SIGKILL");
          r();
        }, 5000);
        child.once("exit", () => {
          clearTimeout(t);
          r();
        });
      });
    }
    await gotrue.close();
    await pg.close();
  };
  const deadline = Date.now() + 30_000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.status === 200) {
        ready = true;
        break;
      }
    } catch {
      // wait for server readiness
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ready) {
    await stop();
    throw new Error(`Server startup timeout.\n${logs.join("")}`);
  }
  return { baseUrl, password, stop };
}

async function loginAs(
  page: Page,
  baseUrl: string,
  email: string,
  password: string,
  returnTo: string,
) {
  await page.goto(`${baseUrl}/entrar?returnTo=${encodeURIComponent(returnTo)}`);
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/entrar")),
    page.getByRole("button", { name: "Entrar en mi cuenta" }).click(),
  ]);
}

async function logout(page: Page, baseUrl: string) {
  await page.evaluate(() =>
    fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }),
  );
  await page.goto(`${baseUrl}/`);
}

async function collectMetrics(page: Page) {
  return page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    const tooSmallTargets: string[] = [];
    const els = Array.from(
      document.querySelectorAll(
        "button, a[href], input:not([type='checkbox']):not([type='radio']), select, textarea",
      ),
    );
    for (const el of els) {
      if (el.classList.contains("oak-skip-link")) continue;
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width === 0 || rect.height === 0 || style.visibility === "hidden") continue;
      if (rect.height < 47.5 || rect.width < 47.5) {
        tooSmallTargets.push(
          `${el.tagName}(${(el.textContent ?? "").trim().slice(0, 30)}):${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
      }
    }
    return { scrollWidth, innerWidth, tooSmallTargets };
  });
}

async function assertNoAssertiveAlerts(page: Page) {
  await expect(page.locator("[role='alert']:not(#__next-route-announcer__)")).toHaveCount(0);
  await expect(page.locator("[aria-live='assertive']:not(#__next-route-announcer__)")).toHaveCount(
    0,
  );
}

let stack: CommsStack | null = null;

test.describe.configure({ mode: "serial" });

test.describe("Organizer Communications Workspace E2E (@p5-mnt-com-ui)", () => {
  test.beforeAll(async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo path.
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    stack = await startCommsStack();
  });

  test.afterAll(async () => {
    if (stack) {
      await stack.stop();
      stack = null;
    }
  });

  test("enforces SSR auth, PII minimization, real preview + real 503 + labeled 202/200/429 UI flows, DRAFT block, ORG_VIEWER readonly, >=7 axe checks (incl. 2 DialogSheet), 320px/zoom200%/reduced-motion", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const { baseUrl, password } = stack!;
    const targetRoute = `/pro/eventos/${ORG_1_PUBLISHED_ID}/comunicaciones`;

    // 1. ANONYMOUS -> redirect to /entrar with clean returnTo
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseUrl}${targetRoute}`);
    await page.waitForURL((u) => u.pathname === "/entrar");
    expect(new URL(page.url()).searchParams.get("returnTo")).toBe(targetRoute);

    // 2. ATHLETE -> 403 StateShell
    await loginAs(page, baseUrl, "atleta.nuevo@oak-demo.invalid", password, targetRoute);
    await expect(page.getByText("No tienes permiso para ver estas comunicaciones")).toBeVisible();
    await assertNoAssertiveAlerts(page);

    // 3. ADMIN -> 403 StateShell
    await logout(page, baseUrl);
    await loginAs(page, baseUrl, "admin.soporte@oak-demo.invalid", password, targetRoute);
    await expect(page.getByText("Acceso restringido", { exact: true }).first()).toBeVisible();
    await assertNoAssertiveAlerts(page);

    // 4. ORG_OWNER Org 1: invalid UUID -> 404, cross-tenant DRAFT -> 404, cross-tenant PUBLISHED -> 403
    await logout(page, baseUrl);
    await loginAs(page, baseUrl, "org1.gestor@oak-demo.invalid", password, targetRoute);

    // Next.js streams HTTP 200 when loading.tsx wraps notFound(); verify rendered 404 boundary + noindex and zero leak.
    await page.goto(`${baseUrl}/pro/eventos/not-a-uuid/comunicaciones`);
    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

    const draftCrossRes = await page.goto(
      `${baseUrl}/pro/eventos/${ORG_2_DRAFT_ID}/comunicaciones`,
    );
    const draftCrossHtml = (await draftCrossRes?.text()) ?? "";
    expect(draftCrossHtml).not.toContain("Carrera Jardines del Tajo");
    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

    await page.goto(`${baseUrl}/pro/eventos/${ORG_2_PUBLISHED_ID}/comunicaciones`);
    await expect(page.getByText("No tienes permiso para ver estas comunicaciones")).toBeVisible();
    await assertNoAssertiveAlerts(page);

    // 5. Own DRAFT -> blocked notice (409 OAK_EVENT_DRAFT), 0 composer form
    await page.goto(`${baseUrl}/pro/eventos/${ORG_1_DRAFT_ID}/comunicaciones`);
    await expect(page.getByText("Evento en borrador: comunicaciones bloqueadas")).toBeVisible();
    await expect(page.getByRole("button", { name: "Previsualizar envío" })).toHaveCount(0);
    await assertNoAssertiveAlerts(page);

    // 6. Own PUBLISHED -> verify strict PII minimization in SSR HTML (C-P5COM-02)
    const publishedRes = await page.goto(`${baseUrl}${targetRoute}`);
    const publishedHtml = (await publishedRes?.text()) ?? "";
    expect(publishedHtml).not.toContain("atleta.historial@oak-demo.invalid");
    expect(publishedHtml).not.toContain("Grupo Demo Montaña Madrid");
    expect(publishedHtml).not.toContain("emergencyContact");
    expect(publishedHtml).not.toContain("totalCents");
    expect(publishedHtml).not.toContain("confirmedAtUtc");
    expect(publishedHtml).not.toContain("clubOrTeam");
    await expect(
      page.getByRole("heading", { level: 1, name: /Comunicaciones de Trail Puentes Viejas/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/Selección vacía: este briefing se enviará a todos los participantes/),
    ).toBeVisible();
    await expect(page.getByText(/Claves Resend sandbox pendientes/)).toBeVisible();
    await assertNoAssertiveAlerts(page);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "p5-com-published-1440.png"),
      fullPage: true,
    });

    // 7. REAL 422 SENSITIVE_DATA_FORBIDDEN mapped via aria-describedby
    const nonReservedTestAddress = ["persona", "example-check.org"].join("@");
    await page.locator("#briefing-subject").fill(`Contacto urgente ${nonReservedTestAddress}`);
    await page
      .locator("#briefing-body")
      .fill("Aviso operativo de prueba para revisar validacion de datos.");
    const [res422] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/preview`) &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Previsualizar envío" }).click(),
    ]);
    expect(res422.status()).toBe(422);
    await expect(page.locator("#briefing-subject")).toHaveAttribute("aria-invalid", "true");
    expect(await page.locator("#briefing-subject").getAttribute("aria-describedby")).toContain(
      "error",
    );
    await assertNoAssertiveAlerts(page);

    // 8. REAL 200 preview + DialogSheet keyboard/Escape + REAL 503 send (RESEND_API_KEY unset)
    await page.locator("#briefing-subject").fill("Aviso salida Trail Puentes Viejas");
    await page
      .locator("#briefing-body")
      .fill("La entrega de dorsales comienza a las 07:30 en el area recreativa.");
    const [previewRes] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes(`/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/preview`) &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Previsualizar envío" }).click(),
    ]);
    expect(previewRes.status()).toBe(200);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const confirmCheckbox = dialog.getByRole("checkbox");
    await expect(confirmCheckbox).not.toBeChecked();
    await expect(
      dialog.getByRole("button", { name: "Confirmar y enviar briefing" }),
    ).toBeDisabled();
    await assertNoAssertiveAlerts(page);

    // Escape closes dialog and restores focus to trigger
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Previsualizar envío" })).toBeFocused();

    // Reopen and hit REAL 503 on POST /send
    await page.getByRole("button", { name: "Revisar vista previa vigente" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("checkbox").check();
    const [real503Res] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().endsWith(`/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/send`) &&
          r.request().method() === "POST",
      ),
      dialog.getByRole("button", { name: "Confirmar y enviar briefing" }).click(),
    ]);
    expect(real503Res.status()).toBe(503);
    await expect(dialog.getByText(/Servicio de correo sandbox no disponible/i)).toBeVisible();
    await assertNoAssertiveAlerts(page);

    // 9. Labeled MOCK_RESEND_202_UI_ONLY + MOCK_RATE_LIMIT_429_UI_ONLY + MOCK_RESEND_200_RETRY_UI_ONLY
    let capturedBatchId = "";
    let capturedIdempotencyKey = "";
    await page.route(
      `**/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/send`,
      async (route) => {
        const req = route.request();
        const body = JSON.parse(req.postData() ?? "{}") as {
          batchId: string;
          confirmSend: boolean;
        };
        capturedBatchId = body.batchId;
        capturedIdempotencyKey = req.headers()["idempotency-key"] ?? "";
        expect(body.confirmSend).toBe(true);
        expect(UUID_REGEX.test(capturedBatchId)).toBe(true);
        expect(UUID_REGEX.test(capturedIdempotencyKey)).toBe(true);
        await route.fulfill({
          status: 202,
          contentType: "application/json",
          headers: { "X-Oak-Test-Mock": "MOCK_RESEND_202_UI_ONLY" },
          body: JSON.stringify({
            batchId: capturedBatchId,
            eventId: ORG_1_PUBLISHED_ID,
            provider: "resend_sandbox",
            totalRecipients: 2,
            sentCount: 1,
            pendingCount: 0,
            failedCount: 1,
            createdAtUtc: "2027-01-02T12:00:00Z",
          }),
        });
      },
    );
    await dialog.getByRole("button", { name: "Confirmar y enviar briefing" }).click();
    await expect(
      page.getByText(/Briefing registrado con envíos pendientes o fallidos/i),
    ).toBeVisible();
    await page.unroute(`**/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/send`);

    await page.route(
      `**/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/batches/${capturedBatchId}/retry`,
      async (route) => {
        await route.fulfill({
          status: 429,
          contentType: "application/json",
          headers: {
            "Retry-After": "60",
            "X-Oak-Test-Mock": "MOCK_RATE_LIMIT_429_UI_ONLY",
          },
          body: JSON.stringify({
            code: "TOO_MANY_REQUESTS",
            httpStatus: 429,
            messageKey: "oak.errors.http.tooManyRequests",
            userMessageEs: "Límite alcanzado.",
            correlationId: "a0000000-0000-4000-8000-000000000429",
          }),
        });
      },
    );
    await page
      .getByRole("button", {
        name: `Reintentar envíos fallidos del lote ${capturedBatchId.slice(0, 8)}-${capturedBatchId.slice(-4)}`,
      })
      .first()
      .click();
    await expect(page.getByText(/60 segundos/)).toBeVisible();
    await page.unroute(
      `**/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/batches/${capturedBatchId}/retry`,
    );

    await page.route(
      `**/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/batches/${capturedBatchId}/retry`,
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "X-Oak-Test-Mock": "MOCK_RESEND_200_RETRY_UI_ONLY" },
          body: JSON.stringify({
            batchId: capturedBatchId,
            eventId: ORG_1_PUBLISHED_ID,
            provider: "resend_sandbox",
            totalRecipients: 2,
            sentCount: 2,
            pendingCount: 0,
            failedCount: 0,
            createdAtUtc: "2027-01-02T12:00:00Z",
          }),
        });
      },
    );
    await page
      .getByRole("button", {
        name: `Reintentar envíos fallidos del lote ${capturedBatchId.slice(0, 8)}-${capturedBatchId.slice(-4)}`,
      })
      .first()
      .click();
    await expect(page.getByText("Lote completado")).toBeVisible();
    await page.unroute(
      `**/api/v1/pro/events/${ORG_1_PUBLISHED_ID}/communications/batches/${capturedBatchId}/retry`,
    );
    await assertNoAssertiveAlerts(page);

    // 10. Explicit @axe-core/playwright wcag22aa checks: 5 viewports + 2 DialogSheet open = 7 checks
    const checks: unknown[] = [];
    let blockingTotal = 0;

    for (const vp of REFERENCE_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${baseUrl}${targetRoute}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await assertNoAssertiveAlerts(page);
      const metrics = await collectMetrics(page);
      expect(metrics.scrollWidth, `${vp.id} overflow`).toBeLessThanOrEqual(metrics.innerWidth);
      expect(metrics.tooSmallTargets, `${vp.id} <48px`).toEqual([]);

      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      const blocking = axe.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      blockingTotal += blocking.length;
      checks.push({
        state: "page",
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        scrollWidth: metrics.scrollWidth,
        innerWidth: metrics.innerWidth,
        tooSmallTargets: metrics.tooSmallTargets,
        blockingCount: blocking.length,
        violations: axe.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodesCount: v.nodes.length,
        })),
      });
      expect(blocking, `${vp.id} axe blocking`).toEqual([]);
    }

    // 2 DialogSheet open axe checks at 320x568 and 1440x900
    for (const vp of [REFERENCE_VIEWPORTS[0], REFERENCE_VIEWPORTS[4]]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${baseUrl}${targetRoute}`);
      await page.locator("#briefing-subject").fill("Aviso accesibilidad dialogo");
      await page
        .locator("#briefing-body")
        .fill("Verificacion automatica de accesibilidad del dialogo de vista previa.");
      await page.getByRole("button", { name: "Previsualizar envío" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await assertNoAssertiveAlerts(page);
      const metrics = await collectMetrics(page);
      expect(metrics.scrollWidth, `dialog ${vp.id} overflow`).toBeLessThanOrEqual(
        metrics.innerWidth,
      );
      expect(metrics.tooSmallTargets, `dialog ${vp.id} <48px`).toEqual([]);

      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      const blocking = axe.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      blockingTotal += blocking.length;
      checks.push({
        state: "preview-dialog-open",
        viewport: vp.name,
        width: vp.width,
        height: vp.height,
        scrollWidth: metrics.scrollWidth,
        innerWidth: metrics.innerWidth,
        tooSmallTargets: metrics.tooSmallTargets,
        blockingCount: blocking.length,
        violations: axe.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodesCount: v.nodes.length,
        })),
      });
      expect(blocking, `dialog ${vp.id} axe blocking`).toEqual([]);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, `p5-com-dialog-${String(vp.width)}.png`),
      });
      await page.keyboard.press("Escape");
    }

    expect(checks.length).toBeGreaterThanOrEqual(7);

    // 11. Zoom 200% (600x400) + prefers-reduced-motion + keyboard Tab focus outline
    await page.setViewportSize({ width: 600, height: 400 });
    await page.goto(`${baseUrl}${targetRoute}`);
    const ov = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(ov.sw, "200% zoom overflow").toBeLessThanOrEqual(ov.iw);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${baseUrl}${targetRoute}`);
    expect(
      await page.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches),
    ).toBe(true);
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Tab");
      const ok = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return true;
        const st = window.getComputedStyle(el);
        return st.outlineStyle !== "none" && Number.parseFloat(st.outlineWidth) >= 2.5;
      });
      expect(ok).toBe(true);
    }

    // 12. ORG_VIEWER readonly check (0 form, 0 mutation buttons)
    await logout(page, baseUrl);
    await loginAs(
      page,
      baseUrl,
      "org2.lector@oak-demo.invalid",
      password,
      `/pro/eventos/${ORG_2_PUBLISHED_ID}/comunicaciones`,
    );
    await expect(page.getByText("Acceso de solo lectura")).toBeVisible();
    await expect(page.getByRole("button", { name: "Previsualizar envío" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Reintentar envíos fallidos/i })).toHaveCount(0);
    await expect(page.locator("#briefing-subject")).toHaveCount(0);
    await assertNoAssertiveAlerts(page);

    const report = {
      route: "/pro/eventos/[eventId]/comunicaciones",
      generatedAtUtc: new Date().toISOString(),
      standard: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      checksCount: checks.length,
      blockingCriticalSeriousTotal: blockingTotal,
      mocksUsed: [
        "MOCK_RESEND_202_UI_ONLY",
        "MOCK_RATE_LIMIT_429_UI_ONLY",
        "MOCK_RESEND_200_RETRY_UI_ONLY",
      ],
      checks,
    };
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo path.
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "axe-p5-mnt-com-ui-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
      "utf8",
    );
  });
});
