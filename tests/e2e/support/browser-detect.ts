import fs from "node:fs";
import { chromium, firefox, webkit } from "@playwright/test";

export type ChromiumSource =
  "env-override" | "playwright-chromium" | "system-chrome" | "system-edge" | "missing";

export interface BrowserEnvironmentReport {
  readonly executablePath: string | undefined;
  readonly chromiumSource: ChromiumSource;
  readonly installedEngines: {
    readonly chromium: boolean;
    readonly firefox: boolean;
    readonly webkit: boolean;
  };
  readonly notInstalledNote: string | null;
}

const SYSTEM_CHROME_CANDIDATES: readonly string[] =
  process.platform === "win32"
    ? [
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      ]
    : process.platform === "darwin"
      ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
      : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];

const SYSTEM_EDGE_CANDIDATES: readonly string[] =
  process.platform === "win32"
    ? [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      ]
    : [];

function safeFileExists(filePath: string | undefined): boolean {
  if (!filePath || filePath.trim().length === 0) {
    return false;
  }
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Checking known browser executable candidates.
    return fs.existsSync(filePath);
  } catch {
    return false;
  }
}

export function detectBrowserEnvironment(): BrowserEnvironmentReport {
  const envOverride = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  const playwrightChromiumPath = chromium.executablePath();
  const hasPlaywrightChromium = safeFileExists(playwrightChromiumPath);
  const hasFirefox = safeFileExists(firefox.executablePath());
  const hasWebkit = safeFileExists(webkit.executablePath());

  let executablePath: string | undefined;
  let chromiumSource: ChromiumSource = "missing";

  if (envOverride && safeFileExists(envOverride)) {
    executablePath = envOverride;
    chromiumSource = "env-override";
  } else if (hasPlaywrightChromium) {
    executablePath = undefined;
    chromiumSource = "playwright-chromium";
  } else {
    const systemChrome = SYSTEM_CHROME_CANDIDATES.find((candidate) => safeFileExists(candidate));
    if (systemChrome) {
      executablePath = systemChrome;
      chromiumSource = "system-chrome";
    } else {
      const systemEdge = SYSTEM_EDGE_CANDIDATES.find((candidate) => safeFileExists(candidate));
      if (systemEdge) {
        executablePath = systemEdge;
        chromiumSource = "system-edge";
      }
    }
  }

  const missingEngines: string[] = [];
  if (chromiumSource === "missing") {
    missingEngines.push("chromium");
  }
  if (!hasFirefox) {
    missingEngines.push("firefox");
  }
  if (!hasWebkit) {
    missingEngines.push("webkit");
  }

  return {
    executablePath,
    chromiumSource,
    installedEngines: {
      chromium: chromiumSource !== "missing",
      firefox: hasFirefox,
      webkit: hasWebkit,
    },
    notInstalledNote:
      missingEngines.length > 0
        ? `Not installed locally: ${missingEngines.join(", ")}. Run in CI or install via 'playwright install'.`
        : null,
  };
}
