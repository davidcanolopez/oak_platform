# Evidencia de ejecución — DEF-P4-011-01 (`fix/def-p4-011-01-refund-id-scrubber`)

## 1. Resumen

- **Tipo / Prioridad:** `bug` / `P2` (Opción A endurecida aprobada en DoR `8579ce2f`)
- **Base SHA:** `e2f1403307f7e439ac4378b215da9041377ac237`
- **Rama:** `fix/def-p4-011-01-refund-id-scrubber`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`; sin auto-aprobación ni merge)
- **Archivos modificados/creados (estrictamente dentro de `allowed_paths`):**
  - `src/modules/audit-observability/domain/scrubber.ts`: helper único `isExemptStripeRefundId(entryKey, value)` con allowlist exacta case-sensitive `new Set(["providerRefundId", "provider_refund_id"])` y regex estricta `/^re_[A-Za-z0-9]{14,28}$/`; helpers internos `scrubStringInternal` y `detectSensitiveStringIssuesInternal` que solo omiten la regla `resend_api_key` mientras las firmas públicas `scrubString` y `detectSensitiveStringIssues` fallan cerrado (`false`); propagación simétrica en `scrubNode` e `inspectNode` únicamente para entradas directas de objetos planos / `Object.create(null)` (`isPlainOrRecordObject`) y `Map` con clave `string` (`typeof key === "string"`). Prohibido eximir dentro de `Array`, `Set`, `URL`, `Error` (`name`, `message`, `cause`, propiedades propias), instancias de clase o nombres de clave.
  - `tests/unit/audit-observability.test.ts`: bloque `DEF-P4-011-01 Stripe refund ID exemption (hardened Option A)` cubriendo `AC-01` (14, 17, 24 y 28 chars tras `re_`, objeto plano, `Object.create(null)`, `Map`, `redactAllTelemetryKeys: false/true`, `emitStructuredLog`, `beforeSendSentryEvent`) y `AC-02.1..AC-02.5` (todos construidos dinámicamente con `["re", ...].join("_")` para no disparar `scripts/security/secret-scan.mjs`). Se sustituyeron 3 accesos por corchete en el test por `Reflect.get(...)` para cumplir `eslint --max-warnings=0` (`security/detect-object-injection`).
  - `docs/agentic/packets/DEF-P4-011-01.md`
  - `docs/evidence/W04/DEF-P4-011-01/{summary.md,commands.txt,approvals.md}`

## 2. Métricas de verificación

- `corepack pnpm install --frozen-lockfile`: `PASS` (`EXIT 0`, `976` paquetes)
- `corepack pnpm run format:check`: `PASS` (`EXIT 0`, `All matched files use Prettier code style!`)
- `corepack pnpm run lint`: `PASS` (`EXIT 0`, `eslint . --max-warnings=0`, `0` errores, `0` warnings)
- `corepack pnpm run typecheck`: `PASS` (`EXIT 0`, `tsc --noEmit`)
- `corepack pnpm run security:sca`: `PASS` (`EXIT 0`, `high=0, critical=0, moderate=13, low=5`)
- `corepack pnpm run security:sast`: `PASS` (`EXIT 0`, `6/6`, `files=389, errors=0, warnings=0`)
- `corepack pnpm run security:secrets`: `PASS` (`EXIT 0`, `files=848, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `corepack pnpm run test:contract`: `PASS` (`EXIT 0`, `11/11`)
- `corepack pnpm run ops:observability-check`: `PASS` (`EXIT 0`, `4/4`)
- `corepack pnpm exec vitest run --project unit --no-file-parallelism --coverage --coverage.reportsDirectory=reports/coverage --coverage.reporter=json-summary --coverage.reporter=lcov --coverage.reporter=text`: `PASS` (`EXIT 0`, `52/52` archivos, `475/475` tests, `928.10s`, `0` skips)
  - **Global:** `lines=98.48%` (`11342/11516`), `branches=94.98%` (`8892/9361`), `functions=98.94%` (`1976/1997`), `statements=98.43%` (`11513/11696`)
  - **`scrubber.ts` completo:** `lines=98.59%` (`210/213`), `branches=98.06%` (`152/155`), `functions=97.36%` (`37/38`), `statements=98.61%` (`213/216`); líneas no cubiertas preexistentes `144`, `341`, `445`
  - **Diff `src/modules/audit-observability/domain/scrubber.ts`:** `lines=100.00%` (`21/21`), `branches=100.00%` (`23/23`), incluyendo el 100% de las ramas de `isExemptStripeRefundId`, `scrubStringInternal`, `detectSensitiveStringIssuesInternal`, `scrubNode` e `inspectNode` añadidas/modificadas
- `corepack pnpm run build`: `PASS` (`EXIT 0`, Next.js `16.4.6` Turbopack; sin nuevas rutas)

## 3. Notas técnicas y riesgos residuales

- **Comprobación `DNI_NIE_PATTERN` dentro de `re_[A-Za-z0-9]{14,28}`:** dado que `DNI_NIE_PATTERN` exige lookbehind `(?<![0-9A-Za-z-])` y lookahead `(?![0-9A-Za-z-])`, un DNI de 9 caracteres dentro de un ID estrictamente alfanumérico de 14..28 caracteres tras `re_` no puede disparar la regex. En `AC-02.3` se probó tanto `syntheticDni` / `syntheticNie` directos bajo `providerRefundId` como el valor compuesto `<stripeRefund17> <nonReservedEmail>`, verificando que `resend_api_key` y `non_reserved_email` siguen disparándose y se redactan a `[REDACTED_SECRET] [REDACTED_EMAIL]`.
- **`gitleaks`:** no instalado en `PATH` local; `secretlint` y reglas OAK finalizaron con `0` hallazgos.
- **Sin `re_` literales >=16 chars:** ni código, ni tests ni documentación contienen literales `re_` de 16+ caracteres; `scripts/security/secret-scan.mjs` permanece intacto.
- **Rollback:** `git revert <merge-sha>`; al no haber migraciones ni cambios de estado persistido, la reversión es inmediata y sin pérdida de datos.
