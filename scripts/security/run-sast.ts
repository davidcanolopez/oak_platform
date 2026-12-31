import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

interface SastCheckResult {
  readonly id: string;
  readonly control: string;
  readonly status: "PASS" | "FAIL";
  readonly details: string;
  readonly findings?: readonly string[];
}

export interface SastReportPayload {
  readonly token: "SAST";
  readonly gate: "G5";
  readonly taskId: "P2-010";
  readonly status: "PASS" | "FAIL";
  readonly timestampUtc: string;
  readonly summary: {
    readonly passed: number;
    readonly failed: number;
    readonly total: number;
  };
  readonly eslintSummary: {
    readonly exitCode: number;
    readonly filesChecked: number;
    readonly errorCount: number;
    readonly warningCount: number;
  } | null;
  readonly typecheckExitCode: number | null;
  readonly checks: readonly SastCheckResult[];
}

const SCANNABLE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);

const ALLOWED_BYPASS_FILES_EXACT = new Set([
  "src/shared/infrastructure/db/admin-client.ts",
  "src/modules/organization/infrastructure/organization-repository.ts",
  "src/modules/payments/infrastructure/payment-webhook-repository.ts",
  "src/modules/communications/infrastructure/communication-outbox-repository.ts",
  "tests/unit/db-infrastructure.test.ts",
  "tests/unit/organization-rbac.test.ts",
]);

const ALLOWED_BYPASS_PREFIXES = ["scripts/db/", "tests/integration/"] as const;

const UI_FORBIDDEN_IMPORT_PATTERNS: readonly { readonly label: string; readonly regex: RegExp }[] =
  [
    { label: "pg", regex: /from\s+["']pg["']/ },
    { label: "@supabase/supabase-js", regex: /from\s+["']@supabase\/supabase-js["']/ },
    { label: "@supabase/ssr", regex: /from\s+["']@supabase\/ssr["']/ },
    { label: "@electric-sql/pglite", regex: /from\s+["']@electric-sql\/pglite["']/ },
    { label: "stripe", regex: /from\s+["']stripe["']/ },
    { label: "resend", regex: /from\s+["']resend["']/ },
    { label: "shared/infrastructure/db", regex: /from\s+["'][^"']*shared\/infrastructure\/db/ },
    { label: "admin-client", regex: /from\s+["'][^"']*admin-client/ },
    { label: "module/infrastructure", regex: /from\s+["']@\/modules\/[^"']+\/infrastructure\// },
  ];

const UI_FORBIDDEN_SINK_PATTERNS: readonly { readonly label: string; readonly regex: RegExp }[] = [
  { label: "localStorage", regex: /\blocalStorage\b/ },
  { label: "sessionStorage", regex: /\bsessionStorage\b/ },
  { label: "dangerouslySetInnerHTML", regex: /\bdangerouslySetInnerHTML\b/ },
  { label: "innerHTML", regex: /\.innerHTML\s*=/ },
  { label: "eval()", regex: /\beval\s*\(/ },
  { label: "new Function()", regex: /\bnew\s+Function\s*\(/ },
];

function parseReportArg(argv: readonly string[]): string {
  let reportPath = "reports/security/sast-fail-closed.json";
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

function resolveCorepackInvocation(args: readonly string[]): {
  readonly execPath: string;
  readonly execArgs: readonly string[];
} {
  if (process.platform === "win32") {
    const corepackJs = path.join(
      path.dirname(process.execPath),
      "node_modules",
      "corepack",
      "dist",
      "corepack.js",
    );
    if (fs.existsSync(corepackJs)) {
      return { execPath: process.execPath, execArgs: [corepackJs, ...args] };
    }
  }
  return { execPath: "corepack", execArgs: args };
}

function walkSourceFiles(rootDir: string, currentDir: string, acc: string[]): void {
  if (!fs.existsSync(currentDir)) {
    return;
  }
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(rootDir, fullPath, acc);
    } else if (entry.isFile() && SCANNABLE_EXTENSIONS.has(path.extname(entry.name))) {
      acc.push(path.relative(rootDir, fullPath).replace(/\\/g, "/"));
    }
  }
}

export function isBypassFileAllowed(normalizedRelPath: string): boolean {
  if (ALLOWED_BYPASS_FILES_EXACT.has(normalizedRelPath)) {
    return true;
  }
  return ALLOWED_BYPASS_PREFIXES.some((prefix) => normalizedRelPath.startsWith(prefix));
}

export function scanBypassConfinement(
  files: readonly { readonly path: string; readonly content: string }[],
): string[] {
  const violations: string[] = [];
  for (const file of files) {
    if (
      file.path === "scripts/security/run-sast.ts" ||
      file.path === "tests/unit/foundation-gates.test.ts"
    ) {
      continue;
    }
    const usesBypassSymbol = /\bwithSystemBypassTx\b/.test(file.content);
    const importsAdminClient =
      /from\s+["'][^"']*db\/admin-client["']|from\s+["']\.\/admin-client["']/.test(file.content);
    const exportsBypassFromDbIndex =
      file.path === "src/shared/infrastructure/db/index.ts" &&
      /(withSystemBypassTx|admin-client)/.test(file.content);

    if (exportsBypassFromDbIndex) {
      violations.push(`${file.path}: must NOT re-export withSystemBypassTx or admin-client.`);
      continue;
    }

    if ((usesBypassSymbol || importsAdminClient) && !isBypassFileAllowed(file.path)) {
      violations.push(
        `${file.path}: unauthorized reference to withSystemBypassTx or admin-client (SEC-CTRL-12).`,
      );
    }
  }
  return violations;
}

export function scanUiLayerBoundaries(
  files: readonly { readonly path: string; readonly content: string }[],
): string[] {
  const violations: string[] = [];
  for (const file of files) {
    if (!file.path.startsWith("src/app/") && !file.path.startsWith("src/components/")) {
      continue;
    }
    for (const rule of UI_FORBIDDEN_IMPORT_PATTERNS) {
      if (rule.regex.test(file.content)) {
        violations.push(`${file.path}: forbidden UI/route import '${rule.label}'.`);
      }
    }
    for (const sink of UI_FORBIDDEN_SINK_PATTERNS) {
      if (sink.regex.test(file.content)) {
        violations.push(`${file.path}: forbidden browser/XSS sink '${sink.label}'.`);
      }
    }
  }
  return violations;
}

export function scanApplicationBypassBoundary(
  files: readonly { readonly path: string; readonly content: string }[],
): string[] {
  const violations: string[] = [];
  for (const file of files) {
    const isAppOrApi =
      file.path.startsWith("src/app/api/") || /^src\/modules\/[^/]+\/application\//.test(file.path);
    if (!isAppOrApi) {
      continue;
    }
    if (/\bwithSystemBypassTx\b/.test(file.content) || /admin-client/.test(file.content)) {
      violations.push(`${file.path}: forbidden admin-client/withSystemBypassTx usage.`);
    }
  }
  return violations;
}

function loadRepositorySourceFiles(repoRoot: string): { path: string; content: string }[] {
  const relPaths: string[] = [];
  for (const subdir of ["src", "scripts", "tests"]) {
    walkSourceFiles(repoRoot, path.join(repoRoot, subdir), relPaths);
  }
  relPaths.sort();
  return relPaths.map((relPath) => {
    const fullPath = path.resolve(repoRoot, relPath);
    return { path: relPath, content: fs.readFileSync(fullPath, "utf8") };
  });
}

function main(): void {
  const reportArg = parseReportArg(process.argv.slice(2));
  const resolvedReport = resolveInsideReports(reportArg);
  const eslintJsonRel = "reports/security/eslint-sast.json";
  const eslintJsonAbs = resolveInsideReports(eslintJsonRel);
  const repoRoot = process.cwd();

  fs.mkdirSync(path.dirname(eslintJsonAbs), { recursive: true });

  const checks: SastCheckResult[] = [];

  const eslintCmd = resolveCorepackInvocation([
    "pnpm",
    "exec",
    "eslint",
    ".",
    "--max-warnings=0",
    "--format",
    "json",
    "--output-file",
    eslintJsonRel,
  ]);
  const eslintProc = spawnSync(eslintCmd.execPath, [...eslintCmd.execArgs], {
    encoding: "utf8",
    shell: false,
  });
  let eslintSummary: SastReportPayload["eslintSummary"] = null;
  let eslintPassed = eslintProc.status === 0;
  try {
    const parsedEslint = JSON.parse(fs.readFileSync(eslintJsonAbs, "utf8")) as {
      errorCount?: number;
      warningCount?: number;
    }[];
    const errorCount = parsedEslint.reduce((sum, item) => sum + (item.errorCount ?? 0), 0);
    const warningCount = parsedEslint.reduce((sum, item) => sum + (item.warningCount ?? 0), 0);
    eslintSummary = {
      exitCode: eslintProc.status ?? 1,
      filesChecked: parsedEslint.length,
      errorCount,
      warningCount,
    };
    if (errorCount > 0 || warningCount > 0) {
      eslintPassed = false;
    }
  } catch {
    eslintPassed = false;
  }
  checks.push({
    id: "eslint_security_sdl_zero_warnings",
    control: "SEC-CTRL-12/SAST",
    status: eslintPassed ? "PASS" : "FAIL",
    details: eslintSummary
      ? `ESLint exit=${String(eslintSummary.exitCode)} files=${String(eslintSummary.filesChecked)} errors=${String(eslintSummary.errorCount)} warnings=${String(eslintSummary.warningCount)}.`
      : `ESLint failed or produced unreadable JSON (exit=${String(eslintProc.status ?? 1)}).`,
  });

  const tscCmd = resolveCorepackInvocation(["pnpm", "exec", "tsc", "--noEmit"]);
  const tscProc = spawnSync(tscCmd.execPath, [...tscCmd.execArgs], {
    encoding: "utf8",
    shell: false,
  });
  const tscExitCode = tscProc.status ?? 1;
  checks.push({
    id: "typescript_no_emit",
    control: "SAST",
    status: tscExitCode === 0 ? "PASS" : "FAIL",
    details:
      tscExitCode === 0
        ? "tsc --noEmit exited 0 with zero type errors."
        : `tsc --noEmit failed (exit=${String(tscExitCode)}): ${(tscProc.stdout + tscProc.stderr).trim().slice(0, 500)}`,
  });

  const eslintConfigContent = fs.readFileSync(path.resolve(repoRoot, "eslint.config.mjs"), "utf8");
  const requiredConfigTokens = [
    "@microsoft/eslint-plugin-sdl",
    "eslint-plugin-security",
    "no-restricted-imports",
    "src/app/**/*.{ts,tsx}",
    "src/components/**/*.{ts,tsx}",
    "src/modules/*/application/**/*.{ts,tsx}",
    "src/modules/*/domain/**/*.{ts,tsx}",
  ];
  const missingTokens = requiredConfigTokens.filter((tok) => !eslintConfigContent.includes(tok));
  checks.push({
    id: "eslint_config_security_rules_present",
    control: "SEC-CTRL-12",
    status: missingTokens.length === 0 ? "PASS" : "FAIL",
    details:
      missingTokens.length === 0
        ? "Verified SDL, security plugin and restricted import boundaries in eslint.config.mjs."
        : `Missing required ESLint rule tokens: ${missingTokens.join(", ")}`,
    ...(missingTokens.length > 0 ? { findings: missingTokens } : {}),
  });

  const files = loadRepositorySourceFiles(repoRoot);
  const bypassViolations = scanBypassConfinement(files);
  checks.push({
    id: "admin_client_bypass_confinement",
    control: "SEC-CTRL-12",
    status: bypassViolations.length === 0 ? "PASS" : "FAIL",
    details:
      bypassViolations.length === 0
        ? "withSystemBypassTx / admin-client strictly confined to allowed files and absent from db/index.ts."
        : `${String(bypassViolations.length)} confinement violation(s) detected.`,
    ...(bypassViolations.length > 0 ? { findings: bypassViolations } : {}),
  });

  const appBoundaryViolations = scanApplicationBypassBoundary(files);
  checks.push({
    id: "api_and_application_bypass_denied",
    control: "SEC-CTRL-12",
    status: appBoundaryViolations.length === 0 ? "PASS" : "FAIL",
    details:
      appBoundaryViolations.length === 0
        ? "0 admin-client/withSystemBypassTx references in src/app/api/** or src/modules/*/application/**."
        : `${String(appBoundaryViolations.length)} API/application bypass violation(s) detected.`,
    ...(appBoundaryViolations.length > 0 ? { findings: appBoundaryViolations } : {}),
  });

  const uiViolations = scanUiLayerBoundaries(files);
  checks.push({
    id: "ui_layer_zero_db_supabase_or_storage",
    control: "SEC-CTRL-12",
    status: uiViolations.length === 0 ? "PASS" : "FAIL",
    details:
      uiViolations.length === 0
        ? "0 DB/Supabase/SDK imports and 0 Web Storage/XSS sinks in src/app/** and src/components/**."
        : `${String(uiViolations.length)} UI boundary violation(s) detected.`,
    ...(uiViolations.length > 0 ? { findings: uiViolations } : {}),
  });

  const passed = checks.filter((c) => c.status === "PASS").length;
  const failed = checks.length - passed;
  const report: SastReportPayload = {
    token: "SAST",
    gate: "G5",
    taskId: "P2-010",
    status: failed === 0 ? "PASS" : "FAIL",
    timestampUtc: new Date().toISOString(),
    summary: { passed, failed, total: checks.length },
    eslintSummary,
    typecheckExitCode: tscExitCode,
    checks,
  };

  fs.mkdirSync(path.dirname(resolvedReport), { recursive: true });
  fs.writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  for (const check of checks) {
    const stream = check.status === "PASS" ? process.stdout : process.stderr;
    stream.write(`[SAST:${check.status}] ${check.id} (${check.control}): ${check.details}\n`);
    if (check.findings) {
      for (const finding of check.findings) {
        process.stderr.write(`  - ${finding}\n`);
      }
    }
  }

  if (report.status !== "PASS") {
    process.stderr.write(
      `[SAST] FAIL (${String(passed)}/${String(checks.length)}) -> ${reportArg}\n`,
    );
    process.exit(1);
  }

  process.stdout.write(
    `[SAST] PASS (${String(passed)}/${String(checks.length)}) -> ${reportArg}\n`,
  );
}

const isDirectEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectEntry) {
  try {
    main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[SAST] ERROR ${message}\n`);
    process.exit(1);
  }
}
