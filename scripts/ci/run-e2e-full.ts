import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { detectBrowserEnvironment } from "../../tests/e2e/support/browser-detect";
import { startLocalE2eStack } from "../../tests/e2e/support/local-stack";

interface PlaywrightStats {
  expected: number;
  unexpected: number;
  flaky: number;
  skipped: number;
}

interface E2eGroupDefinition {
  readonly id: string;
  readonly description: string;
  readonly specs: readonly string[];
  readonly useSharedStack: boolean;
  readonly workers?: number;
  readonly projects: readonly string[];
  readonly ciExtraProjects: readonly string[];
  readonly rawReportRel: string;
}

interface E2eGroupResult {
  readonly id: string;
  readonly description: string;
  readonly specs: readonly string[];
  readonly projects: readonly string[];
  readonly useSharedStack: boolean;
  readonly status: "PASS" | "FAIL";
  readonly exitCode: number;
  readonly durationMs: number;
  readonly stats: PlaywrightStats;
  readonly rawReport: string;
}

const PHASE_SCOPE = "P4-011" as const;

const CONFIGURED_CI_PROJECTS = [
  "chromium-desktop",
  "chromium-mobile",
  "firefox-desktop",
  "webkit-desktop",
  "webkit-mobile",
] as const;

function parseReportArg(argv: readonly string[]): string {
  let reportPath = "reports/e2e/full-results.json";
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

function runPlaywrightCli(args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  const cliPath = path.resolve(process.cwd(), "node_modules", "@playwright", "test", "cli.js");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      stdio: "inherit",
      shell: false,
      env,
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(typeof code === "number" ? code : 1));
  });
}

function readPlaywrightStats(rawJsonAbs: string): { ok: boolean; stats: PlaywrightStats } {
  const empty: PlaywrightStats = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
    const raw = JSON.parse(fs.readFileSync(rawJsonAbs, "utf8")) as {
      stats?: Partial<PlaywrightStats>;
    };
    return {
      ok: true,
      stats: {
        expected: raw.stats?.expected ?? 0,
        unexpected: raw.stats?.unexpected ?? 0,
        flaky: raw.stats?.flaky ?? 0,
        skipped: raw.stats?.skipped ?? 0,
      },
    };
  } catch {
    return { ok: false, stats: empty };
  }
}

function buildIsolatedEnv(rawJsonAbs: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.PLAYWRIGHT_BASE_URL;
  delete env.OAK_E2E_VERIFIED_EMAIL;
  delete env.OAK_E2E_VERIFIED_PASSWORD;
  env.PLAYWRIGHT_JSON_OUTPUT_NAME = rawJsonAbs;
  return env;
}

async function runGroup(
  group: E2eGroupDefinition,
  installedExtraProjects: readonly string[],
): Promise<E2eGroupResult> {
  const projects = [
    ...group.projects,
    ...group.ciExtraProjects.filter((p) => installedExtraProjects.includes(p)),
  ];
  const rawJsonAbs = resolveInsideReports(group.rawReportRel);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.mkdirSync(path.dirname(rawJsonAbs), { recursive: true });

  const projectArgs = projects.map((project) => `--project=${project}`);
  const args = [
    "test",
    ...group.specs,
    ...projectArgs,
    ...(group.workers ? [`--workers=${String(group.workers)}`] : []),
    "--retries=0",
    "--reporter=list,json",
  ];

  process.stdout.write(
    `\n[E2E_FULL] Running group '${group.id}' (${projects.join(", ")}) -> ${group.specs.join(", ")}\n`,
  );

  const startedMs = Date.now();
  let exitCode = 1;

  if (group.useSharedStack) {
    const stack = await startLocalE2eStack();
    try {
      exitCode = await runPlaywrightCli(args, {
        ...process.env,
        PLAYWRIGHT_BASE_URL: stack.baseUrl,
        PLAYWRIGHT_JSON_OUTPUT_NAME: rawJsonAbs,
        OAK_E2E_VERIFIED_EMAIL: stack.verifiedEmail,
        OAK_E2E_VERIFIED_PASSWORD: stack.verifiedPassword,
      });
    } finally {
      await stack.stop();
    }
  } else {
    exitCode = await runPlaywrightCli(args, buildIsolatedEnv(rawJsonAbs));
  }

  const parsed = readPlaywrightStats(rawJsonAbs);
  if (!parsed.ok && exitCode === 0) {
    exitCode = 1;
  }

  const groupPassed =
    exitCode === 0 &&
    parsed.ok &&
    parsed.stats.expected > 0 &&
    parsed.stats.unexpected === 0 &&
    parsed.stats.flaky === 0 &&
    parsed.stats.skipped === 0;

  return {
    id: group.id,
    description: group.description,
    specs: [...group.specs],
    projects,
    useSharedStack: group.useSharedStack,
    status: groupPassed ? "PASS" : "FAIL",
    exitCode,
    durationMs: Date.now() - startedMs,
    stats: parsed.stats,
    rawReport: group.rawReportRel,
  };
}

async function main(): Promise<void> {
  const reportArg = parseReportArg(process.argv.slice(2));
  const resolvedReport = resolveInsideReports(reportArg);
  const browserEnv = detectBrowserEnvironment();

  if (!browserEnv.installedEngines.chromium) {
    throw new Error("No Chromium/Chrome/Edge browser executable found for test:e2e:full.");
  }

  const installedExtraProjects: string[] = [];
  if (browserEnv.installedEngines.firefox) {
    installedExtraProjects.push("firefox-desktop");
  }
  if (browserEnv.installedEngines.webkit) {
    installedExtraProjects.push("webkit-desktop", "webkit-mobile");
  }

  const skippedUninstalledProjects = CONFIGURED_CI_PROJECTS.filter(
    (project) =>
      project !== "chromium-desktop" &&
      project !== "chromium-mobile" &&
      !installedExtraProjects.includes(project),
  );

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.mkdirSync(path.dirname(resolvedReport), { recursive: true });

  const groups: readonly E2eGroupDefinition[] = [
    {
      id: "foundation-discovery-shared",
      description: "Shared-stack auth and discovery specs across desktop & mobile.",
      specs: ["tests/e2e/foundation-auth.spec.ts", "tests/e2e/discovery-catalog.spec.ts"],
      useSharedStack: true,
      projects: ["chromium-desktop", "chromium-mobile"],
      ciExtraProjects: ["firefox-desktop", "webkit-desktop", "webkit-mobile"],
      rawReportRel: "reports/e2e/full-group-foundation-discovery.json",
    },
    {
      id: "a11y-responsive-matrix",
      description: "5-viewport axe-core WCAG 2.2 AA sweep on foundation and discovery routes.",
      specs: ["tests/e2e/a11y-responsive.spec.ts"],
      useSharedStack: true,
      projects: ["chromium-desktop"],
      ciExtraProjects: [],
      rawReportRel: "reports/e2e/full-group-a11y.json",
    },
    {
      id: "isolated-mutations-desktop",
      description:
        "Self-contained stateful specs (perfil, wizard with expired cancel, outcome fixtures, pro workspace & lifecycle) without shared DB collisions or skipped steps.",
      specs: [
        "tests/e2e/perfil-athlete.spec.ts",
        "tests/e2e/registration-wizard.spec.ts",
        "tests/e2e/registration-outcome.spec.ts",
        "tests/e2e/pro-eventos-workspace.spec.ts",
        "tests/e2e/pro-eventos-lifecycle.spec.ts",
      ],
      useSharedStack: false,
      workers: 1,
      projects: ["chromium-desktop"],
      ciExtraProjects: [],
      rawReportRel: "reports/e2e/full-group-isolated-desktop.json",
    },
    {
      id: "p4-011-payment-outcome-full",
      description:
        "Full P4-011 registration + real HMAC-signed webhook + /resultado anti-spoof + multi-actor authz + axe-core across desktop & mobile.",
      specs: ["tests/e2e/registration-payment-full.spec.ts"],
      useSharedStack: false,
      projects: ["chromium-desktop", "chromium-mobile"],
      ciExtraProjects: ["firefox-desktop", "webkit-desktop", "webkit-mobile"],
      rawReportRel: "reports/e2e/full-group-payment-outcome.json",
    },
  ];

  const startedAtUtc = new Date().toISOString();
  const groupResults: E2eGroupResult[] = [];
  for (const group of groups) {
    groupResults.push(await runGroup(group, installedExtraProjects));
  }

  const totalStats: PlaywrightStats = groupResults.reduce<PlaywrightStats>(
    (acc, item) => ({
      expected: acc.expected + item.stats.expected,
      unexpected: acc.unexpected + item.stats.unexpected,
      flaky: acc.flaky + item.stats.flaky,
      skipped: acc.skipped + item.stats.skipped,
    }),
    { expected: 0, unexpected: 0, flaky: 0, skipped: 0 },
  );

  const executedProjects = Array.from(new Set(groupResults.flatMap((g) => g.projects))).sort();
  const allGroupsPassed =
    groupResults.every((g) => g.status === "PASS") &&
    totalStats.expected > 0 &&
    totalStats.unexpected === 0 &&
    totalStats.flaky === 0 &&
    totalStats.skipped === 0;

  const hasFullCrossBrowser = skippedUninstalledProjects.length === 0;
  const g4Status = !allGroupsPassed ? "FAIL" : hasFullCrossBrowser ? "PASS" : "PARTIAL";

  const report = {
    token: "E2E_FULL",
    gate: "G4",
    taskId: "P4-011",
    phaseScope: PHASE_SCOPE,
    status: allGroupsPassed ? "PASS" : "FAIL",
    g4Status,
    startedAtUtc,
    finishedAtUtc: new Date().toISOString(),
    retries: 0,
    dbEngineLocal: "pglite-mono-session",
    configuredCiProjects: [...CONFIGURED_CI_PROJECTS],
    executedProjects,
    skippedUninstalledProjects,
    crossBrowserNote: hasFullCrossBrowser
      ? "All configured Chromium, Firefox and WebKit projects executed."
      : "Chromium executed locally (chromium-desktop, chromium-mobile). Firefox and WebKit remain configured for CI Linux; G4 global stays PARTIAL until CI Linux execution completes.",
    browserEnvironment: {
      chromiumSource: browserEnv.chromiumSource,
      installedEngines: browserEnv.installedEngines,
      notInstalledNote: browserEnv.notInstalledNote,
    },
    stats: totalStats,
    groups: groupResults,
  };

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  if (!allGroupsPassed) {
    process.stderr.write(
      `[E2E_FULL] FAIL (phaseScope=${PHASE_SCOPE} expected=${String(totalStats.expected)} unexpected=${String(totalStats.unexpected)} flaky=${String(totalStats.flaky)} skipped=${String(totalStats.skipped)}) -> ${reportArg}\n`,
    );
    process.exit(1);
  }

  process.stdout.write(
    `[E2E_FULL] PASS (phaseScope=${PHASE_SCOPE} g4Status=${g4Status} expected=${String(totalStats.expected)} unexpected=0 flaky=0 skipped=0 engine=${browserEnv.chromiumSource}) -> ${reportArg}\n`,
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[E2E_FULL] ERROR ${message}\n`);
  process.exit(1);
});
