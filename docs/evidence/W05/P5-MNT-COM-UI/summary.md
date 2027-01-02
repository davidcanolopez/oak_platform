# Resumen de entrega — P5-MNT-COM-UI

- **Tarea:** `P5-MNT-COM-UI` (`/pro/eventos/[eventId]/comunicaciones`)
- **Rama:** `feat/p5-mnt-com-ui`
- **Base SHA:** `e2f1403307f7e439ac4378b215da9041377ac237` (`P5-011 #74` integrada y `G3` revalidado `PASS`)
- **Owner:** `frontend` | **Reviewer esperado:** `qa-e2e` | **Guardian:** `release-guardian`
- **Estado recomendado:** `PEER_REVIEW` (sin auto-aprobación)

## Alcance implementado

1. **Ruta SSR `src/app/pro/eventos/[eventId]/comunicaciones/{page,loading,error}.tsx`:**
   - Auth fail-closed: `ANONYMOUS -> redirect(/entrar?returnTo=...)` limpio, `ADMIN` y cross-tenant `PUBLISHED -> StateShell kind="403"`, UUID inválido y `DRAFT` cross-tenant `-> notFound()` (streaming `404` + `noindex`).
   - Presupuesto SSR `<= 4` llamadas (`enforceRateLimit: false`): `listActiveOrganizations`, `getOrganizerEventDetail`, `listEventCommunications` (`pageSize: 25 <= 50`) y opcional `listEventParticipants` (`estado: "CONFIRMED"`, `pageSize: 50`, omitida para `ORG_VIEWER` y eventos `DRAFT`).
   - Minimización estricta de PII (`C-P5COM-02`): solo `{ registrationId, registrationCode, eventModalityId, modalityName, displayName }` (forzando `"Participante Anonimizado"` si `anonymizedAtUtc !== null` y excluyendo anonimizados del selector con contador entero). Cero `email`, `phone`, `emergencyContact`, `clubOrTeam`, `totalCents`, `confirmedAtUtc` ni `anonymizedAtUtc` en props RSC.
   - `loading.tsx` y `error.tsx` con `<h1>` único y `0` `[role="alert"]` (`CONFLICTO-2`).

2. **Componentes `src/components/pro/communications/**` (barrel propio `index.ts`):**
   - `communications-format.ts`: constantes/validación texto plano (`subject 3..140`, `bodyText 10..4000`), proyección estricta PII, `formatBatchShortCode` (`8+4` chars evitando colisiones visuales/accesibles de UUIDs), `formatBriefingTimestampMadrid`, `formatBriefingRemainingTime`, generador de par UUID (`batchId` + `idempotencyKey`), clave de instantánea para invalidación.
   - `communications-api.ts`: validación Zod de respuestas y mapeo honesto de `401`, `403`, `404`, `409`, `422 SENSITIVE_DATA_FORBIDDEN`, `429 Retry-After` (`pro-briefing-send-10per5m`), `503` y `>= 500` con `correlationId` UUID.
   - `CommunicationsComposer.tsx` + `CommunicationsPreviewDialog.tsx`: aviso sandbox (`OAK_EMAIL_FROM` `.invalid`/`.test`/`.example`) y aviso honesto si faltan claves Resend locales, selección opcional de modalidades (poda automática de inscripciones fuera de modalidades activas) + inscripciones individuales + aviso explícito si la selección está vacía; flujo obligatorio de 2 fases con `DialogSheet`, checkbox `confirmSend` no premarcado, `expiresAtUtc` (15 min `Europe/Madrid`), texto saneado renderizado como texto React puro (`0` HTML crudo), par UUID reutilizado ante fallo de red incierto y regenerado si cambian inputs o caduca, bloqueo `inFlightRef`. Cero almacenamiento en navegador ni logging de `Idempotency-Key`, `subject`, `bodyText` o `previewDigest`.
   - `CommunicationsHistorySection.tsx`: tabla semántica (`>= 768 px`) + tarjetas `<dl>` (`320 px`), paginación SSR `?pagina=N`, retry habilitado cuando `failedCount > 0 || pendingCount > 0` (`POST .../batches/{batchId}/retry`) aclarando códigos permanentes no reintentables (`NON_SYNTHETIC_RECIPIENT_BLOCKED`, `SKIPPED_ANONYMIZED`, `SKIPPED_NOT_CONFIRMED`).
   - `ProCommunicationsWorkspace.tsx`: solo lectura total para `ORG_VIEWER` (`liveMode="off"`, `0` formulario ni botones de mutación) y bloqueo explícito para evento propio en `DRAFT` (`409 OAK_EVENT_DRAFT`).

## Correcciones detectadas durante verificación

1. **Colisión de prefijo de UUID en lotes:** `batchId.slice(0, 8)` colisionaba cuando dos UUIDs compartían los primeros 8 caracteres; sustituido por `formatBatchShortCode` (`${slice(0,8)}-${slice(-4)}`).
2. **Contraste WCAG AA en superficie arena:** `axe-core` detectó `4.49:1` (`--oak-text-secondary` sobre `--oak-surface-canvas`); cambiado a `--oak-text-primary` (`11.34:1`) en `CommunicationsComposer.tsx` y `CommunicationsHistorySection.tsx`.
3. **E2E `secret-scan`:** dirección no reservada construida dinámicamente en `tests/e2e/pro-communications.spec.ts` para probar `422 SENSITIVE_DATA_FORBIDDEN` real sin literales prohibidos en Git.
4. **E2E `next start` env:** añadida `MIGRATION_DATABASE_URL` local al stack PGlite del spec (requerida por `withSystemBypassTx` de `P5-011`).

## Cobertura y accesibilidad

- **Cobertura global (`vitest run --project unit --no-file-parallelism --coverage`):** `98.44% Lines (11934/12123)`, `94.88% Branches (9348/9852)`, `98.39% Statements`, `98.71% Functions`.
- **Cobertura diff `src/` (10 archivos de `P5-MNT-COM-UI`):** `97.58% Lines (605/620)`, `93.14% Branches (475/510)` (requisito `C-P5COM-05`: `>= 90% L y B`).
- **E2E `pro-communications.spec.ts`:** `2/2` proyectos (`chromium-desktop`, `chromium-mobile`), `--retries=0`, `7/7` checks `@axe-core/playwright` (`wcag2a/wcag2aa/wcag21a/wcag21aa/wcag22aa`: `5` viewports + `2` `DialogSheet` abiertos en `320` y `1440`), `0` violaciones totales y `0` blocking, `0` overflow `320 px` y `zoom 200%` (`600x400`), `prefers-reduced-motion: reduce`, targets `>= 48x48 px`, `0` `[role="alert"]`, `0` `[aria-live="assertive"]`.
- **Artefactos visuales y axe:** `axe-p5-mnt-com-ui-report.json`, `p5-com-published-1440.png`, `p5-com-dialog-320.png`, `p5-com-dialog-1440.png`.

## Mocks etiquetados y limitaciones honestas

- En `tests/e2e/pro-communications.spec.ts` se ejecutaron de forma **real** SSR auth, minimización PII, `422 SENSITIVE_DATA_FORBIDDEN`, `POST .../preview` (`200`) y `POST .../send` (`503` sin `RESEND_API_KEY`).
- Se usaron únicamente mocks etiquetados vía `page.route` para los flujos de UI dependientes de claves Resend o rate-limit: `MOCK_RESEND_202_UI_ONLY`, `MOCK_RATE_LIMIT_429_UI_ONLY`, `MOCK_RESEND_200_RETRY_UI_ONLY`.
- No instalados en local: `firefox`, `webkit` y `gitleaks` (cubiertos en CI / `P5-013`).
- `Next.js` con `loading.tsx` transmite HTTP `200` antes de renderizar la vista `404` + `<meta name="robots" content="noindex">` al ejecutar `notFound()`.
- Validación con Resend sandbox real diferida a `P5-013` / `D3`.
