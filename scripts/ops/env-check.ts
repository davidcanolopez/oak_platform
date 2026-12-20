import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { APP_ENVS, type AppEnv, parseEnv, type RawEnvInput } from "../../src/shared/env";
import { parsePublicEnv } from "../../src/shared/public-env";

export interface CliOptions {
  target: AppEnv;
  envFile: string | null;
}

function isAppEnv(value: string): value is AppEnv {
  return (APP_ENVS as readonly string[]).includes(value);
}

export function parseCliArgs(argv: string[]): CliOptions {
  let rawTarget = "";
  let envFile: string | null = null;
  let envFileFlag: "--file" | "--env-file" | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (!arg) {
      continue;
    }

    if (arg.startsWith("--target=")) {
      rawTarget = arg.slice("--target=".length).trim();
    } else if (arg === "--target") {
      const next = argv.at(i + 1);
      if (!next) {
        throw new Error("Missing value after --target.");
      }
      rawTarget = next.trim();
      i += 1;
    } else if (arg.startsWith("--file=") || arg.startsWith("--env-file=")) {
      if (envFileFlag !== null) {
        throw new Error("Specify only one of --file or --env-file.");
      }
      envFileFlag = arg.startsWith("--file=") ? "--file" : "--env-file";
      envFile = arg.slice(envFileFlag.length + 1).trim();
    } else if (arg === "--file" || arg === "--env-file") {
      if (envFileFlag !== null) {
        throw new Error("Specify only one of --file or --env-file.");
      }
      envFileFlag = arg;
      const next = argv.at(i + 1);
      if (!next) {
        throw new Error(`Missing value after ${arg}.`);
      }
      envFile = next.trim();
      i += 1;
    } else {
      throw new Error(`Invalid argument: ${arg}`);
    }
  }

  if (!rawTarget || !isAppEnv(rawTarget)) {
    throw new Error(`Invalid or missing --target. Expected one of: ${APP_ENVS.join("|")}`);
  }

  if (envFileFlag !== null && envFile !== null && envFile.length === 0) {
    throw new Error(`${envFileFlag} path must be non-empty.`);
  }

  return { target: rawTarget, envFile };
}

export function resolveEnvFilePath(rawPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, rawPath);
  const relative = path.relative(repoRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing env file outside repository root: ${rawPath}`);
  }
  return resolved;
}

function stripSurroundingQuotes(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseDotEnvContent(content: string): RawEnvInput {
  const envEntries = new Map<string, string>();
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }

    const lineWithoutExport = trimmed.startsWith("export ")
      ? trimmed.slice("export ".length).trim()
      : trimmed;
    const eqIndex = lineWithoutExport.indexOf("=");
    if (eqIndex <= 0) {
      throw new Error("Malformed line in env file (expected KEY=VALUE).");
    }

    const key = lineWithoutExport.slice(0, eqIndex).trim();
    if (!/^[A-Z0-9_]+$/.test(key)) {
      throw new Error(`Invalid environment variable name in env file: ${key}`);
    }

    const rawValue = lineWithoutExport.slice(eqIndex + 1);
    envEntries.set(key, stripSurroundingQuotes(rawValue));
  }

  return Object.fromEntries(envEntries);
}

export function loadRawEnv(envFile: string | null): RawEnvInput {
  if (envFile === null) {
    return process.env;
  }

  const resolvedPath = resolveEnvFilePath(envFile);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveEnvFilePath().
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Environment file not found: ${envFile}`);
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveEnvFilePath().
  const content = fs.readFileSync(resolvedPath, "utf8");
  return parseDotEnvContent(content);
}

export function main(argv: string[] = process.argv.slice(2)): void {
  const { target, envFile } = parseCliArgs(argv);
  const rawEnv = loadRawEnv(envFile);
  const actualAppEnv = rawEnv.APP_ENV?.trim();

  if (actualAppEnv !== target) {
    const receivedState = actualAppEnv ? "mismatched APP_ENV" : "missing APP_ENV";
    throw new Error(
      `Fail-closed target mismatch: --target=${target} requires APP_ENV=${target} (${receivedState}).`,
    );
  }

  const serverEnv = parseEnv(rawEnv);
  const publicEnv = parsePublicEnv({
    ...rawEnv,
    NEXT_PUBLIC_APP_URL: rawEnv.NEXT_PUBLIC_APP_URL?.trim() || serverEnv.NEXT_PUBLIC_APP_URL,
  });

  const definedServerKeys = Object.values(serverEnv).filter((value) => value !== undefined).length;
  const definedPublicKeys = Object.values(publicEnv).filter((value) => value !== undefined).length;

  process.stdout.write(
    `[ENV_CHECK] PASS target=${serverEnv.APP_ENV} serverFields=${String(definedServerKeys)} publicFields=${String(definedPublicKeys)} livePayments=${serverEnv.OAK_ENABLE_LIVE_PAYMENTS} demoSeed=${serverEnv.OAK_ALLOW_DEMO_SEED}\n`,
  );
}

export function isDirectCliRun(entry: string | undefined = process.argv.at(1)): boolean {
  if (!entry) {
    return false;
  }
  return pathToFileURL(path.resolve(entry)).href === import.meta.url;
}

export function runCli(argv: string[] = process.argv.slice(2)): void {
  try {
    main(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`[ENV_CHECK] FAIL ${message}\n`);
    process.exit(1);
  }
}

if (isDirectCliRun()) {
  runCli();
}
