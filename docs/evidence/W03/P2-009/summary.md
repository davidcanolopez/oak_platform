# Resumen de ejecucion — P2-009

## 1. Alcance e identidad de la tarea

- **Task ID:** `P2-009` (_Instalar logs estructurados, correlation ID y Sentry_).
- **Rama aislada:** `feat/p2-009-observability-sentry` (desde `master @ c6af8eb00d21e43725b71b7b8f6493600df8421b`).
- **Owner:** `devops-release`.
- **Reviewer designado:** `auditor-no-funcional` (revision independiente obligatoria antes de `ACEPTADA`).
- **Estado entregado:** `PEER_REVIEW` (`2026-12-13`).
- **Integridad de scope:** cambios acotados exclusivamente a los `allowed_paths` declarados en `docs/agentic/packets/P2-009.md` (sin solapamiento con `P2-007`; `pnpm-lock.yaml`, `next.config.*`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/styles/**`, `src/components/**`, `public/**`, `sites/**`, `TASK_BOARD.md` y `GATE_STATUS.md` intactos).

## 2. Entregables implementados

| Artefacto | Tipo | Descripcion |
| --- | --- | --- |
| [`src/modules/audit-observability/domain/scrubber.ts`](../../../src/modules/audit-observability/domain/scrubber.ts) | Creado | Scrubber recursivo profundo (`SEC-CTRL-07`) con proteccion frente a referencias circulares (`[CIRCULAR]`) y profundidad maxima (`maxDepth=20`), bloqueo (`PiiViolationError` sin eco de secretos) y redaccion/omision de las `23` llaves PII prohibidas en `AuditLogEntry.metadataSafe` (`dni`, `athleteEmail`, `participantEmail`, `participantName`, `emergency_contact` + `18` originales), correos fuera de `.invalid`/`.example`/`.test`, claves `sk_live_`/`sk_test_`/`re_`/Bearer/JWT/Postgres URLs y DNI/NIE. |
| [`src/modules/audit-observability/infrastructure/logger.ts`](../../../src/modules/audit-observability/infrastructure/logger.ts) | Creado | Generador y validador UUID v4 para `x-oak-correlation-id` (con alias `x-correlation-id`) y emisor JSON estructurado en `stdout` (`timestampUtc`, `level`, `event`, `correlationId`, `appEnv`, `metadataSafe`). |
| [`src/modules/audit-observability/infrastructure/sentry-sanitizer.ts`](../../../src/modules/audit-observability/infrastructure/sentry-sanitizer.ts) | Creado | Hooks obligatorios `beforeSendSentryEvent` y `beforeSendSentryTransaction` (`ADR-003` §2.3) que eliminan cabeceras sensibles (`authorization`, `cookie`, `stripe-signature`), body/cookies, emails, nombres, documentos y tokens; sampling controlado (`0.1` production, `1.0` staging/preview, desactivado en `local`/`test` o sin `SENTRY_DSN`) e inicializacion no bloqueante. |
| [`src/modules/audit-observability/index.ts`](../../../src/modules/audit-observability/index.ts) | Creado | Fachada publica del modulo `audit-observability`. |
| [`src/app/api/health/route.ts`](../../../src/app/api/health/route.ts) | Modificado | Propagacion/emision segura de `x-oak-correlation-id` (y alias `x-correlation-id`) y log JSON estructurado sin PII manteniendo estricto el contrato `HealthStatusResponse` y `Cache-Control: no-store`. |
| [`src/instrumentation.ts`](../../../src/instrumentation.ts), [`sentry.server.config.ts`](../../../sentry.server.config.ts), [`sentry.edge.config.ts`](../../../sentry.edge.config.ts) | Creados | Cableado de Next.js 16 y `@sentry/nextjs@11.14.0` con degradacion segura si falta `SENTRY_DSN` o en `local`/`test` y sanitizacion de cabeceras en `onRequestError`. |
| [`scripts/ops/check-observability.ts`](../../../scripts/ops/check-observability.ts), [`package.json`](../../../package.json) | Creado / Modificado | Script verificador sin PII (`corepack pnpm run ops:observability-check`) que valida scrubber 23 llaves + nested, Sentry `beforeSend`/`beforeSendTransaction` y `correlationId` en `/api/health`, generando `reports/ops/observability.json` (`PASS`, `exit 0`); actualizado unicamente `"ops:observability-check"` en `package.json`. |
| [`tests/unit/audit-observability.test.ts`](../../../tests/unit/audit-observability.test.ts), [`tests/unit/health.test.ts`](../../../tests/unit/health.test.ts) | Creado / Modificado | Suite unitaria de scrubber (`23` llaves en raiz/anidado, ciclos, secretos), logger JSON + `correlationId`, Sentry hooks/sampling, `instrumentation.ts` y `GET /api/health`. |
| [`docs/agentic/packets/P2-009.md`](../../agentic/packets/P2-009.md), [`approvals.md`](./approvals.md), [`commands.txt`](./commands.txt) | Creados | Paquete de trabajo completo y evidencia reproducible de ejecucion post-edicion. |

## 3. Trazabilidad de Criterios de Aceptacion y verificacion

- **AC-01..AC-04:** Verificados mediante la ejecucion consolidada post-edicion registrada verbatim en [`commands.txt`](./commands.txt) (`ops:observability-check`, `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`, `sites/** 19/19 MATCH`, verificacion LF sin BOM, `.invalid` y cero `BANNED_DECK_TERMS`).
- **Cobertura:** `98.24%` lineas / `95.92%` ramas global (`scrubber.ts`: `98.44%` / `97.69%`; `logger.ts`: `95.91%` / `94.23%`; `sentry-sanitizer.ts`: `97.77%` / `94.89%`; `src/instrumentation.ts`: `100%` / `91.66%`; `src/app/api/health/route.ts`: `100%` / `100%`) — ver [`commands.txt`](./commands.txt).

## 4. Rollback y riesgos residuales

- **Rollback:** Cerrar el PR sin fusionar y eliminar `feat/p2-009-observability-sentry` (o `git revert <sha>`), dejando intacto `master @ c6af8eb00d21e43725b71b7b8f6493600df8421b`.
- **Riesgos residuales:**
  1. La persistencia SQL append-only de `AuditLog` (`REVOKE UPDATE/DELETE`) y el registro en rutas de negocio adicionales corresponden a `P2-002`+.
  2. `gitleaks` completo se ejecuta en GitHub Actions Linux CI; localmente Windows ejecuta `secretlint@14.0.1` + reglas deterministicas OAK.
  3. Los secretos reales `SENTRY_DSN` y `SENTRY_AUTH_TOKEN` se aprovisionaran externamente en Vercel/GitHub fuera de Git antes de los despliegues `preview`/`staging`.
