# Resumen de entrega — P2-005

- **Paquete:** `P2-005` — `Organization` y `OrganizationMembership` con autorización `deny-by-default` + cierre de `P2-002 P3-3`
- **Rama:** `feat/p2-005-organization-rbac` (desde `master @ d6839afaaa33cc0111cc40c75631d9ea888c4170`)
- **Owner:** `backend-datos`
- **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`)
- **Estado:** `PEER_REVIEW` (sin fusionar; prohibida la autoaprobación)

## 1. Cambios implementados

1. **Cierre `P2-002 P3-3` (`src/shared/infrastructure/db/pool.ts`):** captura de `rollbackError` en `catch` (normalizando valores no-`Error` a `Error`) y paso a `client.release(releaseError)` en `finally`, destruyendo sockets sucios en `pg-pool` y preservando siempre el error original. Probado en `tests/unit/db-infrastructure.test.ts`.
2. **Dominio puro (`src/modules/organization/domain/**`):**
   - `organization.ts`, `organization-errors.ts`, `membership.ts`, `rbac-policy.ts` sin imports de `next/*`, `@supabase/*`, `pg`, `node:*`, `zod` ni `process.env`.
   - Máquina de estados `INVITED -> ACTIVE -> REVOKED -> INVITED` con `72 h` TTL, validación de hash SHA-256 en tiempo constante, limpieza inmediata de `invited_email` / `invitation_token_hash` / `invitation_expires_at_utc` en `ACTIVE` y `REVOKED`, bloqueo de `REVOKED -> ACTIVE` directo (`409 MEMBERSHIP_REINVITE_REQUIRED`), guarda `409 LAST_ORG_OWNER_CANNOT_BE_REMOVED` (`INV-10`) y reinvitación `user_id = null` + nuevo hash `72 h`.
   - Matriz RBAC `deny-by-default` alineada a `API_AND_EVENT_CONTRACTS.md` §6 (`ORG_OWNER`, `ORG_MANAGER`, `ORG_VIEWER`, `403` para `ORG_VIEWER` en mutaciones/CSV/briefing, `403` para `ORG_MANAGER` en invitar/revocar/reinvitar, bloqueo `INVITED`/`REVOKED`/cross-tenant y segregación total de `ADMIN` en `/pro/**`).
3. **Contratos, casos de uso y repositorio:**
   - `src/shared/contracts/organization.ts`: esquemas Zod `strictObject` `1:1` con `oak-api.v1.json` (`pageSize <= 50`).
   - `src/modules/organization/application/**` y `index.ts`: `acceptInvitation`, `inviteMember`, `revokeMember` (+ `expireStaleInvitations`), `reinviteMember`, `listActiveOrganizations` (+ `getPublicOrganizationSummary` y `listOrganizationMembers`), `requireOrgMembership` y `executeOrganizationRoute`.
   - `src/modules/organization/infrastructure/organization-repository.ts`: token CSPRNG `256 bits` almacenado únicamente como `SHA-256`, `timingSafeEqual` contra digest/buffer dummy, `SELECT ... ORDER BY id ASC FOR UPDATE` en revocación, `AuditLog` sin emails/tokens/hashes (e inserción previa al `UPDATE` en revocación para soportar auto-revocación con `>= 2` owners bajo `FORCE RLS`).
4. **5 Route Handlers `/api/v1/pro/**`:**
   - `POST` (+ defensivo `GET 405 Allow: POST`, `TM-19`) `/api/v1/pro/invitations/accept`
   - `GET /api/v1/pro/organizations/[organizationId]/members`
   - `POST /api/v1/pro/organizations/[organizationId]/members/invite` (`201`)
   - `POST /api/v1/pro/organizations/[organizationId]/members/[membershipId]/revoke` (`200`)
   - `POST /api/v1/pro/organizations/[organizationId]/members/[membershipId]/reinvite` (`200`)
   - Todos solo importan `next/server` y `@/modules/organization`, validan `Origin`/`Host` en mutaciones y devuelven `Cache-Control: no-store` + `x-oak-correlation-id`.

## 2. Cobertura y resultados

| Métrica | Resultado |
| --- | --- |
| `format:check` / `lint` (`--max-warnings=0`) / `typecheck` | `PASS` (`0` warnings) |
| `test:unit` | `10` ficheros, `93/93 PASS` |
| Cobertura global (`test:coverage`) | `92.47 %` líneas / `92.26 %` statements / `91.47 %` funciones / `90.43 %` ramas |
| Cobertura `src/modules/organization/domain/**` | **`100 %` líneas / `100 %` ramas / `100 %` funciones** (`4/4` ficheros) |
| Cobertura `src/shared/contracts/organization.ts` | **`100 %` líneas / `100 %` ramas / `100 %` funciones** |
| Cobertura `src/shared/infrastructure/db/pool.ts` | **`100 %` líneas / `90.9 %` ramas / `100 %` funciones** |
| `test:integration` (PGlite `FORCE RLS`) | `4` ficheros, `15/15 PASS` |
| `build` (`Next.js 16.4.6` Turbopack) | `PASS` (`5/5` rutas `/api/v1/pro/**` dinámicas) |
| `security:sca` | `PASS` (`high=0`, `critical=0`, `moderate=14`, `low=1`) |
| `security:secrets` | `PASS` (`files=357`, `findings=0`) |
| `sites/**` SHA-256 baseline | `19/19 MATCH` |
| Higiene (`LF`/sin BOM/`.invalid`/`BANNED_DECK_TERMS`) | `PASS` (`0` violaciones) |
