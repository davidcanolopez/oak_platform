import { describe, expect, it } from "vitest";
import { evaluateContractChecks } from "../../scripts/ci/run-contract-checks";
import {
  isBypassFileAllowed,
  scanApplicationBypassBoundary,
  scanBypassConfinement,
  scanUiLayerBoundaries,
} from "../../scripts/security/run-sast";
import { detectBrowserEnvironment } from "../e2e/support/browser-detect";

describe("P2-010 Foundation gate runners (fail-closed checks)", () => {
  it("passes all frozen contract checks against repository contracts", () => {
    const report = evaluateContractChecks();
    expect(report.token).toBe("CONTRACT_TEST");
    expect(report.status).toBe("PASS");
    expect(report.summary.failed).toBe(0);
    expect(report.summary.passed).toBe(report.summary.total);
  });

  it("allows admin-client bypass only in sanctioned paths and flags violations", () => {
    expect(isBypassFileAllowed("src/shared/infrastructure/db/admin-client.ts")).toBe(true);
    expect(
      isBypassFileAllowed("src/modules/organization/infrastructure/organization-repository.ts"),
    ).toBe(true);
    expect(
      isBypassFileAllowed("src/modules/payments/infrastructure/payment-webhook-repository.ts"),
    ).toBe(true);
    expect(
      isBypassFileAllowed(
        "src/modules/communications/infrastructure/communication-outbox-repository.ts",
      ),
    ).toBe(true);
    expect(
      isBypassFileAllowed("src/modules/communications/application/dispatch-confirmation-emails.ts"),
    ).toBe(false);
    expect(
      isBypassFileAllowed("src/modules/communications/infrastructure/resend-email-client.ts"),
    ).toBe(false);
    expect(isBypassFileAllowed("src/app/api/webhooks/stripe/route.ts")).toBe(false);
    expect(isBypassFileAllowed("src/modules/payments/application/process-stripe-webhook.ts")).toBe(
      false,
    );
    expect(isBypassFileAllowed("src/modules/payments/infrastructure/payment-repository.ts")).toBe(
      false,
    );
    expect(isBypassFileAllowed("scripts/db/seed.ts")).toBe(true);
    expect(isBypassFileAllowed("tests/integration/rls-isolation.test.ts")).toBe(true);
    expect(isBypassFileAllowed("src/app/api/v1/auth/login/route.ts")).toBe(false);
    expect(isBypassFileAllowed("src/modules/identity/application/login-password.ts")).toBe(false);

    const bypassViolations = scanBypassConfinement([
      {
        path: "src/app/api/v1/bad/route.ts",
        content:
          'import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";\nexport const x = withSystemBypassTx;',
      },
      {
        path: "src/shared/infrastructure/db/index.ts",
        content: 'export { withSystemBypassTx } from "./admin-client";',
      },
      {
        path: "src/modules/organization/infrastructure/organization-repository.ts",
        content: 'import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";',
      },
    ]);
    expect(bypassViolations).toHaveLength(2);
    expect(bypassViolations[0]).toContain("src/app/api/v1/bad/route.ts");
    expect(bypassViolations[1]).toContain("src/shared/infrastructure/db/index.ts");
  });

  it("flags unauthorized admin-client references in API routes and application layer", () => {
    const violations = scanApplicationBypassBoundary([
      {
        path: "src/modules/identity/application/bad-use-case.ts",
        content: 'import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";',
      },
      {
        path: "src/app/api/v1/bad/route.ts",
        content: 'import "@/shared/infrastructure/db/admin-client";',
      },
      {
        path: "src/modules/organization/infrastructure/organization-repository.ts",
        content: 'import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";',
      },
    ]);
    expect(violations).toHaveLength(2);
  });

  it("flags DB imports and Web Storage/XSS sinks in UI layers", () => {
    const violations = scanUiLayerBoundaries([
      {
        path: "src/components/bad/Unsafe.tsx",
        content:
          'import { Pool } from "pg";\nwindow.localStorage.setItem("k", "v");\nexport const a = Pool;',
      },
      {
        path: "src/app/bad/page.tsx",
        content:
          'import { createClient } from "@supabase/supabase-js";\nexport const c = createClient;',
      },
      {
        path: "src/components/ok/Safe.tsx",
        content: "export function Safe() { return null; }",
      },
    ]);
    expect(violations.length).toBeGreaterThanOrEqual(3);
  });

  it("detects browser environment honestly without inventing absent engines", () => {
    const env = detectBrowserEnvironment();
    expect([
      "env-override",
      "playwright-chromium",
      "system-chrome",
      "system-edge",
      "missing",
    ]).toContain(env.chromiumSource);
    expect(typeof env.installedEngines.chromium).toBe("boolean");
    expect(typeof env.installedEngines.firefox).toBe("boolean");
    expect(typeof env.installedEngines.webkit).toBe("boolean");
    if (!env.installedEngines.firefox || !env.installedEngines.webkit) {
      expect(env.notInstalledNote).toContain("Not installed locally");
    }
  });
});
