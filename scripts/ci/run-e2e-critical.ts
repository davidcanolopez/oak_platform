import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { detectBrowserEnvironment } from "../../tests/e2e/support/browser-detect";
import { startLocalE2eStack } from "../../tests/e2e/support/local-stack";

const CRITICAL_PROJECTS = ["chromium-desktop", "chromium-mobile"] as const;
type CriticalProject = (typeof CRITICAL_PROJECTS)[number];

interface PlaywrightStats {
  readonly expected: number;
  readonly unexpected: number;
  readonly flaky: number;
  readonly skipped: number;
}

interface PerProjectResult {
  readonly project: CriticalProject;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly stats: PlaywrightStats;
  readonly errorsCount: number;
  readonly passed: boolean;
}

interface ParsedProjectReport {
  readonly stats: PlaywrightStats;
  readonly durationMs: number;
  readonly startTime: string | undefined;
  readonly suites: readonly unknown[];
  readonly errors: readonly unknown[];
  readonly config: Record<string, unknown> | undefined;
}

type ParseProjectReportResult =
  | { readonly ok: true; readonly report: ParsedProjectReport }
  | { readonly ok: false; readonly error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseNonNegativeFiniteInt(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0
  ) {
    return null;
  }
  return value;
}

function parseNonNegativeFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function zeroStats(): PlaywrightStats {
  return { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
}

function isStatsPassing(exitCode: number, stats: PlaywrightStats, errorsCount: number): boolean {
  return (
    exitCode === 0 &&
    stats.expected > 0 &&
    stats.unexpected === 0 &&
    stats.flaky === 0 &&
    stats.skipped === 0 &&
    errorsCount === 0
  );
}

function parseProjectRawReport(filePath: string, relativePath: string): ParseProjectReportResult {
  let content: string;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
    content = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: `Missing or unreadable Playwright JSON report (${relativePath}): ${message}`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Invalid JSON in Playwright report (${relativePath}): ${message}` };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: `Playwright report must be a JSON object (${relativePath}).` };
  }

  if (!isPlainObject(parsed.stats)) {
    return {
      ok: false,
      error: `Missing or invalid stats object in Playwright report (${relativePath}).`,
    };
  }

  const expected = parseNonNegativeFiniteInt(parsed.stats.expected);
  const unexpected = parseNonNegativeFiniteInt(parsed.stats.unexpected);
  const flaky = parseNonNegativeFiniteInt(parsed.stats.flaky);
  const skipped = parseNonNegativeFiniteInt(parsed.stats.skipped);

  if (expected === null || unexpected === null || flaky === null || skipped === null) {
    return {
      ok: false,
      error: `Stats counts must be finite non-negative integers in Playwright report (${relativePath}).`,
    };
  }

  let durationMs = 0;
  if (parsed.stats.duration !== undefined) {
    const parsedDuration = parseNonNegativeFiniteNumber(parsed.stats.duration);
    if (parsedDuration === null) {
      return {
        ok: false,
        error: `stats.duration must be a finite non-negative number in Playwright report (${relativePath}).`,
      };
    }
    durationMs = parsedDuration;
  }

  if (!Array.isArray(parsed.suites)) {
    return {
      ok: false,
      error: `Missing or invalid suites array in Playwright report (${relativePath}).`,
    };
  }

  if (!Array.isArray(parsed.errors)) {
    return {
      ok: false,
      error: `Missing or invalid errors array in Playwright report (${relativePath}).`,
    };
  }

  const startTime =
    typeof parsed.stats.startTime === "string" && parsed.stats.startTime.length > 0
      ? parsed.stats.startTime
      : undefined;

  const config = isPlainObject(parsed.config) ? parsed.config : undefined;

  return {
    ok: true,
    report: {
      stats: { expected, unexpected, flaky, skipped },
      durationMs,
      startTime,
      suites: parsed.suites,
      errors: parsed.errors,
      config,
    },
  };
}

function mergePlaywrightConfig(
  baseConfig: Record<string, unknown> | undefined,
  nextConfig: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!baseConfig) {
    return nextConfig ? { ...nextConfig } : undefined;
  }
  if (!nextConfig) {
    return baseConfig;
  }
  const baseProjects = Array.isArray(baseConfig.projects) ? baseConfig.projects : [];
  const nextProjects = Array.isArray(nextConfig.projects) ? nextConfig.projects : [];
  const mergedProjects = [...baseProjects];
  const seenIds = new Set<string>();
  for (const item of baseProjects) {
    if (isPlainObject(item) && typeof item.id === "string") {
      seenIds.add(item.id);
    }
  }
  for (const item of nextProjects) {
    const id = isPlainObject(item) && typeof item.id === "string" ? item.id : undefined;
    if (id === undefined || !seenIds.has(id)) {
      if (id !== undefined) {
        seenIds.add(id);
      }
      mergedProjects.push(item);
    }
  }
  return {
    ...baseConfig,
    projects: mergedProjects,
  };
}

function removeFileIfExists(filePath: string): void {
  // Caller verifies filePath resides inside reports/ via resolveInsideReports.
  fs.rmSync(filePath, { force: true });
}

function ensureParentDir(filePath: string): void {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function parseReportArg(argv: readonly string[]): string {
  let reportPath = "reports/e2e/critical-results.json";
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

async function main(): Promise<void> {
  const reportArg = parseReportArg(process.argv.slice(2));
  const resolvedReport = resolveInsideReports(reportArg);
  const rawPlaywrightJsonRel = "reports/e2e/critical-playwright-raw.json";
  const rawPlaywrightJsonAbs = resolveInsideReports(rawPlaywrightJsonRel);
  const projectRawPaths = CRITICAL_PROJECTS.map((project) => {
    const relativePath = `reports/e2e/critical-playwright-${project}-raw.json`;
    return {
      project,
      relativePath,
      absolutePath: resolveInsideReports(relativePath),
    };
  });

  // Fail-closed anti-stale cleanup before browser checks or Playwright launch.
  for (const entry of projectRawPaths) {
    removeFileIfExists(entry.absolutePath);
  }
  removeFileIfExists(rawPlaywrightJsonAbs);
  removeFileIfExists(resolvedReport);

  const browserEnv = detectBrowserEnvironment();
  if (!browserEnv.installedEngines.chromium) {
    throw new Error("No Chromium/Chrome/Edge browser executable found for test:e2e:critical.");
  }

  ensureParentDir(resolvedReport);
  ensureParentDir(rawPlaywrightJsonAbs);

  const startedAtUtc = new Date().toISOString();
  const perProject: PerProjectResult[] = [];
  const combinedSuites: unknown[] = [];
  const combinedErrors: unknown[] = [];
  let combinedConfig: Record<string, unknown> | undefined;
  let combinedDurationMs = 0;
  let firstStartTime: string | undefined;

  for (const entry of projectRawPaths) {
    process.stdout.write(
      `\n[E2E_CRITICAL] Starting isolated stack for project=${entry.project} (retries=0)...\n`,
    );
    const projectStartMs = Date.now();
    let projectExitCode = 1;
    const projectErrors: unknown[] = [];

    try {
      const stack = await startLocalE2eStack();
      try {
        projectExitCode = await runPlaywrightCli(
          [
            "test",
            `--project=${entry.project}`,
            "--grep",
            "@p0",
            "--retries=0",
            "--reporter=list,json",
          ],
          {
            ...process.env,
            PLAYWRIGHT_BASE_URL: stack.baseUrl,
            PLAYWRIGHT_JSON_OUTPUT_NAME: entry.absolutePath,
            OAK_E2E_VERIFIED_EMAIL: stack.verifiedEmail,
            OAK_E2E_VERIFIED_PASSWORD: stack.verifiedPassword,
          },
        );
      } finally {
        await stack.stop();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      projectExitCode = projectExitCode === 0 ? 1 : projectExitCode;
      projectErrors.push({ message: `[${entry.project}] ${message}` });
      process.stderr.write(`[E2E_CRITICAL] Project ${entry.project} error: ${message}\n`);
    }

    const parsedResult = parseProjectRawReport(entry.absolutePath, entry.relativePath);
    let projectStats = zeroStats();

    if (parsedResult.ok) {
      projectStats = parsedResult.report.stats;
      combinedDurationMs += parsedResult.report.durationMs;
      if (firstStartTime === undefined && parsedResult.report.startTime !== undefined) {
        firstStartTime = parsedResult.report.startTime;
      }
      combinedConfig = mergePlaywrightConfig(combinedConfig, parsedResult.report.config);
      combinedSuites.push(...parsedResult.report.suites);
      projectErrors.push(...parsedResult.report.errors);
    } else {
      projectExitCode = projectExitCode === 0 ? 1 : projectExitCode;
      projectErrors.push({ message: `[${entry.project}] ${parsedResult.error}` });
    }

    combinedErrors.push(...projectErrors);
    const projectDurationMs = Math.max(0, Date.now() - projectStartMs);
    const projectPassed = isStatsPassing(projectExitCode, projectStats, projectErrors.length);

    perProject.push({
      project: entry.project,
      exitCode: projectExitCode,
      durationMs: projectDurationMs,
      stats: projectStats,
      errorsCount: projectErrors.length,
      passed: projectPassed,
    });

    process.stdout.write(
      `[E2E_CRITICAL] Project ${entry.project}: ${projectPassed ? "PASS" : "FAIL"} (exitCode=${String(projectExitCode)} expected=${String(projectStats.expected)} unexpected=${String(projectStats.unexpected)} flaky=${String(projectStats.flaky)} skipped=${String(projectStats.skipped)} errors=${String(projectErrors.length)} durationMs=${String(projectDurationMs)})\n`,
    );
  }

  const aggregateStats = perProject.reduce<PlaywrightStats>(
    (acc, item) => ({
      expected: acc.expected + item.stats.expected,
      unexpected: acc.unexpected + item.stats.unexpected,
      flaky: acc.flaky + item.stats.flaky,
      skipped: acc.skipped + item.stats.skipped,
    }),
    zeroStats(),
  );

  const combinedRawReport = {
    ...(combinedConfig ? { config: combinedConfig } : {}),
    suites: combinedSuites,
    errors: combinedErrors,
    stats: {
      startTime: firstStartTime ?? startedAtUtc,
      duration: combinedDurationMs,
      expected: aggregateStats.expected,
      unexpected: aggregateStats.unexpected,
      flaky: aggregateStats.flaky,
      skipped: aggregateStats.skipped,
    },
  };

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.writeFileSync(rawPlaywrightJsonAbs, `${JSON.stringify(combinedRawReport, null, 2)}\n`, "utf8");

  const firstFailedProject = perProject.find((item) => item.exitCode !== 0);
  const exitCode = firstFailedProject
    ? firstFailedProject.exitCode
    : combinedErrors.length > 0
      ? 1
      : 0;

  const allProjectsPassed =
    perProject.length === CRITICAL_PROJECTS.length && perProject.every((item) => item.passed);
  const aggregatePassed = isStatsPassing(exitCode, aggregateStats, combinedErrors.length);
  const passed = allProjectsPassed && aggregatePassed;

  const report = {
    token: "E2E_CRITICAL",
    gate: "G4",
    taskId: "P2-010",
    status: passed ? "PASS" : "FAIL",
    startedAtUtc,
    finishedAtUtc: new Date().toISOString(),
    exitCode,
    retries: 0,
    projects: [...CRITICAL_PROJECTS],
    perProject,
    browserEnvironment: {
      chromiumSource: browserEnv.chromiumSource,
      installedEngines: browserEnv.installedEngines,
      notInstalledNote: browserEnv.notInstalledNote,
    },
    stats: aggregateStats,
    errorsCount: combinedErrors.length,
    rawReport: rawPlaywrightJsonRel,
  };

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  if (!passed) {
    process.stderr.write(
      `[E2E_CRITICAL] FAIL (expected=${String(aggregateStats.expected)} unexpected=${String(aggregateStats.unexpected)} flaky=${String(aggregateStats.flaky)} skipped=${String(aggregateStats.skipped)} errors=${String(combinedErrors.length)}) -> ${reportArg}\n`,
    );
    process.exit(1);
  }

  process.stdout.write(
    `[E2E_CRITICAL] PASS (expected=${String(aggregateStats.expected)} unexpected=0 flaky=0 skipped=0 errors=0 engine=${browserEnv.chromiumSource}) -> ${reportArg}\n`,
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[E2E_CRITICAL] ERROR ${message}\n`);
  process.exit(1);
});
