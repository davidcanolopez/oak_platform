import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { detectBrowserEnvironment } from "../../tests/e2e/support/browser-detect";
import { startLocalE2eStack } from "../../tests/e2e/support/local-stack";

function parseArgs(argv: readonly string[]): {
  readonly runs: number;
  readonly reportPath: string;
} {
  let runs = 3;
  let reportPath = "reports/e2e/flake-check.json";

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
    } else if (arg.startsWith("--runs=")) {
      runs = Number.parseInt(arg.slice("--runs=".length).trim(), 10);
    } else if (arg === "--runs") {
      const next = argv.at(i + 1);
      if (!next) {
        throw new Error("Missing number after --runs.");
      }
      runs = Number.parseInt(next.trim(), 10);
      i += 1;
    } else {
      throw new Error(`Invalid argument: ${arg}`);
    }
  }

  if (!Number.isInteger(runs) || runs < 1 || runs > 10) {
    throw new Error(`Invalid --runs value (${String(runs)}). Expected integer 1..10.`);
  }
  return { runs, reportPath };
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
  const { runs, reportPath } = parseArgs(process.argv.slice(2));
  const resolvedReport = resolveInsideReports(reportPath);
  const browserEnv = detectBrowserEnvironment();

  if (!browserEnv.installedEngines.chromium) {
    throw new Error("No Chromium/Chrome/Edge browser executable found for test:e2e:flake.");
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.mkdirSync(path.dirname(resolvedReport), { recursive: true });

  const startedAtUtc = new Date().toISOString();
  const iterationResults: {
    readonly iteration: number;
    readonly status: "PASS" | "FAIL";
    readonly exitCode: number;
    readonly durationMs: number;
    readonly stats: {
      readonly expected: number;
      readonly unexpected: number;
      readonly flaky: number;
      readonly skipped: number;
    };
  }[] = [];

  for (let iteration = 1; iteration <= runs; iteration += 1) {
    process.stdout.write(
      `\n[E2E_FLAKE] Starting iteration ${String(iteration)}/${String(runs)} (retries=0)...\n`,
    );
    const iterStart = Date.now();
    const rawJsonAbs = resolveInsideReports(`reports/e2e/flake-run-${String(iteration)}-raw.json`);
    const stack = await startLocalE2eStack();
    let exitCode = 1;

    try {
      exitCode = await runPlaywrightCli(
        [
          "test",
          "--project=chromium-desktop",
          "--project=chromium-mobile",
          "--grep",
          "@p0",
          "--retries=0",
          "--reporter=list,json",
        ],
        {
          ...process.env,
          PLAYWRIGHT_BASE_URL: stack.baseUrl,
          PLAYWRIGHT_JSON_OUTPUT_NAME: rawJsonAbs,
          OAK_E2E_VERIFIED_EMAIL: stack.verifiedEmail,
          OAK_E2E_VERIFIED_PASSWORD: stack.verifiedPassword,
        },
      );
    } finally {
      await stack.stop();
    }

    let stats = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
      const raw = JSON.parse(fs.readFileSync(rawJsonAbs, "utf8")) as {
        stats?: Partial<typeof stats>;
      };
      stats = {
        expected: raw.stats?.expected ?? 0,
        unexpected: raw.stats?.unexpected ?? 0,
        flaky: raw.stats?.flaky ?? 0,
        skipped: raw.stats?.skipped ?? 0,
      };
    } catch {
      exitCode = exitCode === 0 ? 1 : exitCode;
    }

    const iterPass =
      exitCode === 0 &&
      stats.expected > 0 &&
      stats.unexpected === 0 &&
      stats.flaky === 0 &&
      stats.skipped === 0;

    iterationResults.push({
      iteration,
      status: iterPass ? "PASS" : "FAIL",
      exitCode,
      durationMs: Date.now() - iterStart,
      stats,
    });
  }

  const passedRuns = iterationResults.filter((r) => r.status === "PASS").length;
  const allPassed = passedRuns === runs;

  const report = {
    token: "E2E_FLAKE_CHECK",
    gate: "G4",
    taskId: "P2-010",
    status: allPassed ? "PASS" : "FAIL",
    startedAtUtc,
    finishedAtUtc: new Date().toISOString(),
    iterations: runs,
    retries: 0,
    passedRuns,
    failedRuns: runs - passedRuns,
    browserEnvironment: {
      chromiumSource: browserEnv.chromiumSource,
      installedEngines: browserEnv.installedEngines,
      notInstalledNote: browserEnv.notInstalledNote,
    },
    runs: iterationResults,
  };

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/.
  fs.writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  if (!allPassed) {
    process.stderr.write(
      `[E2E_FLAKE] FAIL (${String(passedRuns)}/${String(runs)} iterations passed) -> ${reportPath}\n`,
    );
    process.exit(1);
  }

  process.stdout.write(
    `[E2E_FLAKE] PASS (${String(passedRuns)}/${String(runs)} iterations passed, retries=0, engine=${browserEnv.chromiumSource}) -> ${reportPath}\n`,
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[E2E_FLAKE] ERROR ${message}\n`);
  process.exit(1);
});
