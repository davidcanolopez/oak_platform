# Congelación Contractual V1 — Product + Brand + Architecture (`CONTRACT_FREEZE_V1`)

- **Task ID:** `P1-013` (_Congelar Product + Brand + Architecture Contract_)
- **Estado del entregable:** `PEER_REVIEW` (owner `release-guardian`, reviewer independiente `auditor-no-funcional != release-guardian`; **no auto-aprobado** ni pre-marcado `ACEPTADA`)
- **Rama aislada:** `feat/p1-013-contract-freeze`
- **Línea base congelada:** `master @ 8793e30d2608cc23bebf7b5be12f88aa06c1646b`
- **Fecha de congelación:** `2026-12-10`
- **Manifiesto legible por máquina:** [`docs/evidence/W02/P1-013/contract-freeze-manifest.json`](../evidence/W02/P1-013/contract-freeze-manifest.json) (`48/48` artefactos con SHA-256 reales)

---

## 1. Línea Base de Gobierno y Puertas Verificadas

| Elemento               | Estado                                      | Evidencia / SHA                                                                          | Detalle normativo                                                                                                                                                                                                                                                                                |
| ---------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Gate `G0` Baseline** | `PASS` (revalidado `2026-12-10`)            | `5f80ec76942f5073597d43b3e22ec0d8dd384c0f` -> `8793e30d2608cc23bebf7b5be12f88aa06c1646b` | `14/14` requisitos `G0`, `50` paquetes npm + `pnpm@10.34.9`, `9/9` checks activos `exit 0`, `21/21` scripts futuros `exit 2`, `19/19` `sites/** MATCH`. Continuidad revalidada el `2026-12-10` tras `P1-MNT-01`, `P1-012` y `P1-MNT-02` (`DATA_CLASSIFICATION_RETENTION.md` §6.2 `SEC-CTRL-06`). |
| **Decisión `D0`**      | `APPROVED` (`2026-11-20`)                   | `7ce3f5c` / [`DECISION_LOG.md`](./DECISION_LOG.md)                                       | Trail y running en Comunidad de Madrid, Deportista + Organizador por invitación + Admin/Soporte auditable (`AC-J08`), Stripe modo `test`, `Favoritos` incluido y `15/15` exclusiones V1 vigiladas negativamente.                                                                                 |
| **Decisión `D1`**      | `APPROVED` (`2026-12-04`)                   | `7232b13` / PR `#20` `73af501d5ab8016e377469df730a471b315d4565`                          | Aprobación explícita `"ok a todo"` (`User (David)`) sobre `D1-01..D1-14`, respaldada por `P1-007` (`playwright-a11y-report.json`: `0` violaciones `axe-core`, `0` overflow).                                                                                                                     |
| **Tareas Fase 1**      | `14/14` `ACEPTADA` + `P1-013` `PEER_REVIEW` | [`TASK_BOARD.md`](./TASK_BOARD.md)                                                       | `P1-001..P1-012`, `P1-MNT-01` y `P1-MNT-02` en `ACEPTADA` sobre `master @ 8793e30d2608cc23bebf7b5be12f88aa06c1646b`. Fases `2..8` (`PENDIENTE_P1-013`) permanecen en `PROPUESTA` hasta `PEER_REVIEW PASS` de `auditor-no-funcional` y merge de `P1-013`.                                         |

### Inventario de tareas de Fase 1 integradas en `master`

| Task ID     | Commit SHA                                 | PR #         | Merge SHA                                  | Estado        |
| ----------- | ------------------------------------------ | ------------ | ------------------------------------------ | ------------- |
| `P1-001`    | `9a5d8ac9765f0364dada5cb7d123c98ff5ce1ae4` | `#6`         | `db0bfd9499cb32817e1b7a19fb2a76859a520f38` | `ACEPTADA`    |
| `P1-002`    | `f800dee8a088effaee8289404e7211952bdb6612` | `#8`         | `cdebd34cc0674f26e8d868437003862b88fb07dd` | `ACEPTADA`    |
| `P1-003`    | `e172db0929482cf83b1078942f1e7f262bb260ec` | `#10`        | `07915003f52af1607353d9b629cdefbfeba118f3` | `ACEPTADA`    |
| `P1-004`    | `ac9201d5e53fe306241f896a0317dec7629f3cf4` | `#9`         | `3551da0201e3c9f42a6c5717058f999229516545` | `ACEPTADA`    |
| `P1-005`    | `69bfb063d1627297f8d48a2982622d60f9c9f510` | `#7`         | `1a22dacb468d141d0e0707540be2d02abda743df` | `ACEPTADA`    |
| `P1-006`    | `54539457b264d75b04c3e78815c62794bd5ac4d8` | `#11`        | `b94307ea0f251fd8696f66941dd87aa16272dd7a` | `ACEPTADA`    |
| `P1-007`    | `0e57c2e31f5f94ffe3af47855172ff8f90854c1f` | `#13`        | `5beccb1ccac20dea0011e128ddd836ced4bd8be8` | `ACEPTADA`    |
| `P1-008`    | `e599dd3b7c016ea75a8f7e49db6fafb2f0e2ab6c` | `#12`        | `5dd0d3a7bbdc98a4f35be99b4738985eeb541c27` | `ACEPTADA`    |
| `P1-009`    | `42ddfb7c4811db8f730e69d04d6989b4a0c40433` | `#14`        | `195596b76c9ce1d7bfa2dc91b83865f1d3093607` | `ACEPTADA`    |
| `P1-010`    | `5ce16e00dc58a1145e3798f6080e1e1cbd99e933` | `#16`        | `7c9c620e1229a4cb6983bed8c684b23b490f8b89` | `ACEPTADA`    |
| `P1-011`    | `44dae19a21ca78ea419f60379554101f9f12c0c6` | `#15`        | `c0daf796113a898d412536a78092d494bea5c341` | `ACEPTADA`    |
| `P1-MNT-01` | `99e7a50c17e688d0496ba84ddafcb9ad5c19f9c9` | `#17`        | `0ca50faae51fb5af38ccacd6a3b944b9468575e2` | `ACEPTADA`    |
| `P1-012`    | `7232b1396ae1e32b61082840bed4ad53c4d951e8` | `#20`        | `73af501d5ab8016e377469df730a471b315d4565` | `ACEPTADA`    |
| `P1-MNT-02` | `f5a1429d38679220368781485b1b016a273a0f1e` | `#19`        | `8793e30d2608cc23bebf7b5be12f88aa06c1646b` | `ACEPTADA`    |
| `P1-013`    | Pendiente de commit final y merge          | PR pendiente | Pendiente                                  | `PEER_REVIEW` |

---

## 2. Ratificaciones Formales de Congelación

### 2.1 Ratificación de conflictos documentales `P1-010` (`REQUIREMENTS_TO_TESTS_MATRIX.md` §1.1)

Conforme a la jerarquía de fuentes de `AGENTS.md`, el Release Guardian **ratifica formalmente** los dos escalados abiertos de `P1-010`:

1. **Equivalencia `NFR-01..NFR-10` (`REQUIREMENTS_TO_TESTS_MATRIX.md` §4) vs `Baseline NFR-01..NFR-09` (`REQUIREMENTS_BASELINE.md` §2):** se preservan los `10/10` IDs de matriz con mapeo 1:1 sin omitir ningún umbral:
   - `NFR-01` -> `Baseline NFR-01`, `Baseline NFR-02` (`P0`)
   - `NFR-02` -> `Baseline NFR-09` (`P0`)
   - `NFR-03` -> `Baseline NFR-04` (`P0`)
   - `NFR-04` -> `Baseline NFR-04` (`P0`)
   - `NFR-05` -> `Baseline NFR-04` (`P0`)
   - `NFR-06` -> `Baseline NFR-05` (`P0`)
   - `NFR-07` -> `Baseline NFR-08` (`P0`)
   - `NFR-08` -> `Baseline NFR-03` (`P0`)
   - `NFR-09` -> `Baseline NFR-06`, `Baseline NFR-07` (`P1`)
   - `NFR-10` -> `Baseline NFR-08` (`P0`)
2. **Adopción definitiva de prioridades `AC-J05-03 = P0`, `AC-J03-05 = P1`, `AC-J04-03 = P1` frente a `TRACEABILITY_MATRIX_TEMPLATE.md` (`P0-007`):** se ratifica la cadena normativa superior (`REQUIREMENTS_BASELINE.md`, `V1_SCOPE_AND_EXCLUSIONS.md` y `FUNCTIONAL_ACCEPTANCE_CRITERIA.md`), fijando `AC-J05-03 = P0`, `AC-J03-05 = P1` y `AC-J04-03 = P1` en los `44/44` `AC-*` de V1.

### 2.2 Cierre contractual `SEC-CTRL-01..03` y `SEC-CTRL-06..10` (`P1-MNT-02` -> `CLOSED_AT_P1_013`)

Se ratifica la integración verificada de `P1-MNT-02` (`PR #19` `8793e30`) y se transiciona en `docs/security/security-controls-audit.v1.json` el estado de los `8` controles contractuales de `CONTRACT_IMPLEMENTED_PEER_REVIEW` a **`CLOSED_AT_P1_013`**, manteniendo sus verificaciones runtime trazadas a Fase 2+:

| Control       | Origen          | Cierre contractual congelado                                                                                                                                                                                                    | Verificación runtime downstream |
| ------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `SEC-CTRL-01` | `P1-009-REV-01` | `cancelMyRegistration` declara `$ref` `400 BadRequest`, `422 UnprocessableEntity` y `429 TooManyRequests` en `oak-api.v1.json`.                                                                                                 | `P2-010`, `P4-002`              |
| `SEC-CTRL-02` | `P1-009-REV-01` | `56/56` operaciones con `x-oak-slo.rateLimitPolicy` declaran `429` `$ref #/components/responses/TooManyRequests` (`Retry-After`).                                                                                               | `P2-010`                        |
| `SEC-CTRL-03` | `P1-009-REV-01` | `API_AND_EVENT_CONTRACTS.md` §3.3 sincroniza 1:1 las `23` etiquetas granulares `rateLimitPolicy` sobre las `56` operaciones.                                                                                                    | `P2-010`                        |
| `SEC-CTRL-06` | `P1-008-OBS-03` | `DATA_CLASSIFICATION_RETENTION.md` §6.2 alineado con `BR-01` (`club_or_team = NULL`, `email = deleted-<reg_id>@anon.oak.invalid`, `full_name = Participante Anonimizado`), con continuidad `G0 = PASS` revalidada `2026-12-10`. | `P2-002`, `P7-007`              |
| `SEC-CTRL-07` | `P1-009-P3-01`  | `AuditLogEntry.properties.metadataSafe.not.anyOf` ampliado a `23` llaves (`+5` alias PII: `dni`, `athleteEmail`, `participantEmail`, `participantName`, `emergency_contact`) + scrubber recursivo profundo en §8.2.             | `P2-009`, `P2-010`              |
| `SEC-CTRL-08` | `P1-009-P3-02`  | `EVT-COM-02` (`ORGANIZER_BRIEFING`) en `oak-events.v1.json` declara `actorRole: ["ORG_OWNER", "ORG_MANAGER"]`.                                                                                                                  | `P5-011`                        |
| `SEC-CTRL-09` | `P1-009-P3-03`  | Matriz `ADMIN` §6–§7 reconciliada con `x-oak-rbac` (`403` estricto en endpoints personales de atleta/favoritos/trayectoria/`/pro`; `"ADMIN"` en `48/56` `deniedRoles`).                                                         | `P2-005`, `P2-010`              |
| `SEC-CTRL-10` | `P1-009-P3-04`  | `SafeInternalReturnTo` endurecido con regex ECMA-262 en `oak-api.v1.json` + pre-normalización `lowercase` y `singleDecodeOnly` en §5.3, preservando `'/'` exacto.                                                               | `P2-004`, `P2-010`              |

---

## 3. Obligaciones Abiertas Vinculantes para Fase 2+ y Pre-`P2-007`

### 3.1 Controles de seguridad en estado `OPEN_ACTION_REQUIRED` (`5/13`)

| Control       | Severidad     | Owner            | Gate obligatorio | Gates de seguimiento                   | Alcance obligatorio                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ------------- | ---------------- | ---------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SEC-CTRL-04` | `HIGH` (`P1`) | `backend-datos`  | **`P2-002`**     | `P4-006`                               | Índice único parcial `provider_payment_intent_id` con `WHERE provider_payment_intent_id IS NOT NULL AND status <> 'FAILED'` para reconciliación tardía `Rama A`.                                                                                                                                                                                    |
| `SEC-CTRL-11` | `HIGH` (`P1`) | `backend-datos`  | **`P2-002`**     | `P2-006`, `P2-010`                     | `ENABLE` + `FORCE ROW LEVEL SECURITY` en `17` tablas, rol `oak_app_runtime` sin `BYPASSRLS` bajo `withRlsContext`, FK compuesta `(event_id, organization_id)` en `EventPrivateOps`, `REVOKE UPDATE/DELETE` en `AuditLog`/`ConsentRecord`, `CHECK (document_type IS NULL AND document_number IS NULL)` y `CHECK (reserved_count <= capacity_limit)`. |
| `SEC-CTRL-12` | `HIGH` (`P1`) | `devops-release` | **`P2-010`**     | `P2-001`, `P2-004`, `P2-005`           | Reglas ESLint bloqueando acceso directo UI->BD (`src/app`, `src/components`), confinamiento `admin-client.ts`, `src/shared/env.ts` fail-closed (`sk_live_` sin `D3`, `OAK_ALLOW_DEMO_SEED` en `production`), validación `Origin`/`Host` CSRF y `Cache-Control: no-store`.                                                                           |
| `SEC-CTRL-05` | `HIGH` (`P1`) | `backend-datos`  | **`P4-006`**     | `P4-011`, `P4-012`                     | Reconciliación determinista de `charge.refunded` en `Rama B LATE_SETTLEMENT_CONFLICT` vía `reconcilesCompensationId`/`payment_intent`, cerrando compensación `REFUNDED` y `PaymentWebhookEvent = PROCESSED` + `AL-04` sin mutar `Payment(FAILED)`.                                                                                                  |
| `SEC-CTRL-13` | `HIGH` (`P1`) | `backend-datos`  | **`P4-006`**     | `P4-012`, `P5-002`, `P5-008`, `P7-005` | Firma HMAC `stripe-signature` sobre `rawBody`, magic bytes + strip EXIF + rechazo `415` SVG en `EventMedia`, `SafeCsvCell` `'` + `AuditLog` en export CSV, `auth_time <= 15 min` en RGPD y MFA `aal2` + `reason` en `/soporte`.                                                                                                                     |

### 3.2 Hallazgos de prototipo `P1-007` (`SPEC-05` / `SPEC-06`) y activos obligatorios pre-`P2-007` (`D1`)

- **`P1-007 P2-02` (`SPEC-05` / `TC-UNIT-A11Y-H1-01` -> `P2-007`, `G4`–`G5`):** garantizar unicidad de `<h1>` (`h1Count === 1`) en estados `loading`/`delayed`/`error`/`offline` y vista `403 ORG_VIEWER /comunicaciones`.
- **`P1-007 P3-02` (`SPEC-06` / `TC-UNIT-A11Y-ANA-01` -> `P2-007`/`P5-010`, `G4`–`G5`):** añadir tabla HTML semántica equivalente sincronizada con el gráfico SVG en `/pro/eventos/:eventId/analitica`.
- **Activos definitivos obligatorios antes de UI de producción `P2-007` (`D1`):**
  1. **`D1-03`:** masters SVG definitivos del logotipo, área de respeto y favicon.
  2. **`D1-04`:** ficheros binarios locales `.woff2` (`Sora`/`Inter` subsetted `<= 120 KB`, sin peticiones a Google Fonts CDN) y registro de licencias.
  3. **`D1-12`:** fotografía definitiva con _rights log_ y pipeline AVIF/WebP responsive.
- **Invariantes transversales `D1` vigentes:** `oak.color.muted.700` (`#4D6258`) restringido a `surface.raised` (`cream.100`, `4.8515:1`) y texto no denso (prohibido texto denso/pequeño sobre `sand.300`, `4.4954:1`); `blocked_by_D1_09` activo (`422 POLICY_LOCKED_BY_D1_09`); `ORG_VIEWER` en solo lectura (`403` CSV/briefing); UI en `es-ES` con promesa maestra `"Your next challenge starts here."` y firma `"Overcome. Achieve. Keep going."` preservadas en inglés en `/`.

---

## 4. Inventario Criptográfico Congelado (`48/48` artefactos SHA-256)

Cualquier modificación posterior a cualquiera de los siguientes `48` artefactos invalida `CONTRACT_FREEZE_V1` y obliga a reabrir `P1-013` y los gates afectados según `QUALITY_GATES.md` §8.

|   # | Ruta congelada                                            | Categoría      |   Bytes | SHA-256                                                            | Tarea origen                  | Editado en `P1-013` |
| --: | --------------------------------------------------------- | -------------- | ------: | ------------------------------------------------------------------ | ----------------------------- | ------------------- |
|   1 | `docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md`          | `product`      |  184084 | `4e403a8d24b79d44052d93b13829b8fa01885ca248349fcc2bf1f098533190a9` | `P1-003`                      | No                  |
|   2 | `docs/product/PERSONAS_AND_DATA_CATALOG.md`               | `product`      |  134804 | `a2dd12bfa9127980047b94ebce83e8db7f5a4b141baa2041a4954f7b77a5d64b` | `P1-002`                      | No                  |
|   3 | `docs/product/V1_SCOPE_AND_EXCLUSIONS.md`                 | `product`      |   61411 | `861d32a372c31e1c5cb8530c19c7ee78a82345b846ac365d6e16697cd28d54c9` | `P1-001`                      | No                  |
|   4 | `docs/brand/BRAND_UX_CONTRACT.md`                         | `brand`        |   40275 | `8090c1082a8460324b788e29de4671817a3d68ec0997f3bdc49a92c52ab94af1` | `P0-001 / D1 (P1-012)`        | No                  |
|   5 | `docs/brand/CANONICAL_TOKENS_AND_CONTRAST.md`             | `brand`        |   26209 | `e534833b2ed41afc44e09639649400bc5c8a49b963ff8b19c54d50a56511575f` | `P1-005`                      | No                  |
|   6 | `docs/brand/COMPONENT_AND_STATE_INVENTORY.md`             | `brand`        |  126604 | `357c16d5426a0bb995875f197dcfad00dbfafe17d6ddfd106a6961d22f2db289` | `P1-006`                      | No                  |
|   7 | `docs/brand/CONTRAST_MATRIX.md`                           | `brand`        |   31811 | `ff6b4d0df3cc2d9d7937271368c5f0125a3ca558545bb4464b033da63031745f` | `P1-005`                      | No                  |
|   8 | `docs/brand/G0_BRAND_UX_BASELINE.md`                      | `brand`        |   31889 | `da52c5587f78403e22afd813243d027e86744d9f5690426d18f889b79c308017` | `P0-011`                      | No                  |
|   9 | `docs/brand/INFORMATION_ARCHITECTURE_AND_ROUTES.md`       | `brand`        |   91175 | `c946d9753c7ec03d459d22246d48fa8606739656ada40f71293e429a19b9877f` | `P1-004`                      | No                  |
|  10 | `docs/brand/PROTOTYPE_WALKTHROUGH.md`                     | `brand`        |   21107 | `b4724dd6e8f165c8fb85561d295dd93c5aae18efdf860f180ed1a593162047ed` | `P1-007`                      | No                  |
|  11 | `docs/brand/prototype/index.html`                         | `brand`        |     957 | `056e9031afaf29d08a88614961639a939e8b78b947a023f60e748a90b4a68ba0` | `P1-007`                      | No                  |
|  12 | `docs/brand/prototype/prototype.js`                       | `brand`        |  257844 | `8863579fc0e50389ccf6fe46e5e132da22d7c946268dbc4101f81b67f64b617c` | `P1-007`                      | No                  |
|  13 | `docs/brand/prototype/styles.css`                         | `brand`        |   41792 | `c3764f86ffefe85fec8a8807c5f81ccfca82b6d9d9557386e51ecf4ad2da53b7` | `P1-007`                      | No                  |
|  14 | `docs/brand/tokens.oak.v1.json`                           | `brand`        |   87765 | `01d8cde36c9c64e63c582f1b8168d71b8dd03a1878cdcc953f4c20a1c9794a17` | `P1-005`                      | No                  |
|  15 | `docs/architecture/SYSTEM_ARCHITECTURE.md`                | `architecture` |   18815 | `922ca1f0c3c65dda95b2623980dc1ebdb07b0acbb5334d91ba73b110350be815` | `P0-003`                      | No                  |
|  16 | `docs/architecture/DOMAIN_MODEL_AND_INVARIANTS.md`        | `architecture` |  179734 | `e25b55239a286f54077f5c08380b0d0e7dec0bc14492a1d33d331118af0ef61b` | `P1-008`                      | No                  |
|  17 | `docs/architecture/API_AND_EVENT_CONTRACTS.md`            | `architecture` |  130497 | `7da0c9ceb45f13892f826f658b97e7489113a23a95cd23b0963367d298309b63` | `P1-009 / P1-MNT-02`          | No                  |
|  18 | `docs/architecture/contracts/oak-api.v1.json`             | `contracts`    |  246555 | `6e73138ec6a7e8fb449394ce55b41b72b1bd9e174953f439bdd02d6713cdf868` | `P1-009 / P1-MNT-02`          | No                  |
|  19 | `docs/architecture/contracts/oak-events.v1.json`          | `contracts`    |   44127 | `09b39e56612c66bb83776718615a6bf00ccacd3aeff106392fe4faaca99a0fea` | `P1-009 / P1-MNT-02`          | No                  |
|  20 | `docs/qa/TEST_STRATEGY.md`                                | `qa`           |   26836 | `a568833f70d350854b6d2cfd75f9101a04e5d2505b068495ef861e6c0a51388b` | `P0-007`                      | No                  |
|  21 | `docs/qa/BROWSER_VIEWPORT_MATRIX.md`                      | `qa`           |   17351 | `566609dbadc1c7751db2a83b5cdf2142a26251854fc5173711a3be8d3af2c5a5` | `P0-007`                      | No                  |
|  22 | `docs/qa/REQUIREMENTS_TO_TESTS_MATRIX.md`                 | `qa`           |  355307 | `04ef3074d81abfc5f7b6dc38044a1fea8cbfaeae6703bf6262051e4962438bfc` | `P1-010`                      | No                  |
|  23 | `docs/qa/requirements-traceability.v1.json`               | `qa`           |  442233 | `bfcc97bab7cd8b26aaf0b75fb91a021b69789918940a54fdf633840cf48c4b87` | `P1-010`                      | No                  |
|  24 | `docs/security/DATA_CLASSIFICATION_RETENTION.md`          | `security`     |   52835 | `6cf55b1da16812d61de20475bee0951b162b5cf6b91e2a4a3b6509e3abb2e81a` | `P0-006 / P1-MNT-02`          | No                  |
|  25 | `docs/security/THREAT_MODEL.md`                           | `security`     |   33397 | `5a1679cc2cfa610795da94af69be51aee2637c83df2ebc83a0cfc2af19cecfac` | `P0-006`                      | No                  |
|  26 | `docs/security/THREAT_MODEL_V1_REVIEW.md`                 | `security`     |   63654 | `e18e20c26e16b8392af63bae008f3cc14b7af1f555ed2495c1be750e9444097b` | `P1-011 / P1-MNT-02`          | No                  |
|  27 | `docs/security/security-controls-audit.v1.json`           | `security`     |  178710 | `b9ec904bf4f249683a3a23ed600646bb16f643b5850f76dcef4d9ff6c5ab7d62` | `P1-011 / P1-MNT-02 / P1-013` | Sí (`P1-013`)       |
|  28 | `docs/agentic/DECISION_LOG.md`                            | `governance`   |    3450 | `895e33d676a193a23d427203c7da8e357f7c17718cd4dd87d09aed74122511a5` | `P0-002 / P1-012`             | No                  |
|  29 | `docs/agentic/GATE_STATUS.md`                             | `governance`   |   14370 | `f0a08492a950fb213d062ea6f14adf304fd3781cb5edd3bbcc338f1a199886e4` | `P0-010 / P1-013`             | Sí (`P1-013`)       |
|  30 | `sites/oak-brand-deck/.openai/hosting.json`               | `sites`        |     106 | `0108e58f6ff101f4c4d93939a45e0895c15b718e3eb8f979612ac5f6fdedfe3b` | `P0-001 (immutable deck)`     | No                  |
|  31 | `sites/oak-brand-deck/dist/assets/oak-community.png`      | `sites`        | 2650696 | `70f5cbc27d6677fb8797d73c36b7a7b65c204e9702c901015e9c9344d30a5983` | `P0-001 (immutable deck)`     | No                  |
|  32 | `sites/oak-brand-deck/dist/assets/oak-cyclist.png`        | `sites`        | 3077806 | `18b18a780057953ef14556b5468ff79d982f82929ab09f7a8eb1b66e7b3a6db7` | `P0-001 (immutable deck)`     | No                  |
|  33 | `sites/oak-brand-deck/dist/assets/oak-logo.png`           | `sites`        |  953997 | `6b96e813fc665fb6b2cc13cd10587056170be35f837dad4d745a5b0a4cc09f90` | `P0-001 (immutable deck)`     | No                  |
|  34 | `sites/oak-brand-deck/dist/assets/oak-mark.svg`           | `sites`        |     530 | `e56c161d76a79e4975477352917649d14787e89321cf8f5ba6fbb44a25b56d9b` | `P0-001 (immutable deck)`     | No                  |
|  35 | `sites/oak-brand-deck/dist/assets/oak-runner.png`         | `sites`        | 2521210 | `9caa213e41bc5c098502f40eac40203ed21bea6c5b1a69ddf67d5d3890425227` | `P0-001 (immutable deck)`     | No                  |
|  36 | `sites/oak-brand-deck/dist/assets/topography.svg`         | `sites`        |    1025 | `56957e93350569e8550d89fec66c10e4dcdf2f8e8e67146fd7ee89e436e35bbb` | `P0-001 (immutable deck)`     | No                  |
|  37 | `sites/oak-brand-deck/dist/index.html`                    | `sites`        |   18866 | `5dfcfd6d2140ba1312afe9e5c0a7ca4d5429e7822d39b2de0ecb8efa951c8154` | `P0-001 (immutable deck)`     | No                  |
|  38 | `sites/oak-brand-deck/dist/script.js`                     | `sites`        |    2754 | `bb04e917e63e91220902cdc462a72358eeb9f0da01dc7e0543cf5c467d2a9045` | `P0-001 (immutable deck)`     | No                  |
|  39 | `sites/oak-brand-deck/dist/styles.css`                    | `sites`        |   28538 | `8fd8477a63a10d52d6f849b7c71a2d2a76d2ac2994c474839d583b1ff6abee23` | `P0-001 (immutable deck)`     | No                  |
|  40 | `sites/oak-web-design-deck/dist/assets/oak-community.png` | `sites`        | 2650696 | `70f5cbc27d6677fb8797d73c36b7a7b65c204e9702c901015e9c9344d30a5983` | `P0-001 (immutable deck)`     | No                  |
|  41 | `sites/oak-web-design-deck/dist/assets/oak-cyclist.png`   | `sites`        | 3077806 | `18b18a780057953ef14556b5468ff79d982f82929ab09f7a8eb1b66e7b3a6db7` | `P0-001 (immutable deck)`     | No                  |
|  42 | `sites/oak-web-design-deck/dist/assets/oak-logo.png`      | `sites`        |  953997 | `6b96e813fc665fb6b2cc13cd10587056170be35f837dad4d745a5b0a4cc09f90` | `P0-001 (immutable deck)`     | No                  |
|  43 | `sites/oak-web-design-deck/dist/assets/oak-mark.svg`      | `sites`        |     530 | `e56c161d76a79e4975477352917649d14787e89321cf8f5ba6fbb44a25b56d9b` | `P0-001 (immutable deck)`     | No                  |
|  44 | `sites/oak-web-design-deck/dist/assets/oak-runner.png`    | `sites`        | 2521210 | `9caa213e41bc5c098502f40eac40203ed21bea6c5b1a69ddf67d5d3890425227` | `P0-001 (immutable deck)`     | No                  |
|  45 | `sites/oak-web-design-deck/dist/assets/topography.svg`    | `sites`        |    1025 | `56957e93350569e8550d89fec66c10e4dcdf2f8e8e67146fd7ee89e436e35bbb` | `P0-001 (immutable deck)`     | No                  |
|  46 | `sites/oak-web-design-deck/dist/index.html`               | `sites`        |   29206 | `2a1aeca8c93bb3fae3a635c039a3423c655e48a4026adaad7295cea715827583` | `P0-001 (immutable deck)`     | No                  |
|  47 | `sites/oak-web-design-deck/dist/script.js`                | `sites`        |    2644 | `fabadc01a07bf93dd190c986b4956fc7514e05b92d1e5220a05ce1ebec8ea19e` | `P0-001 (immutable deck)`     | No                  |
|  48 | `sites/oak-web-design-deck/dist/styles.css`               | `sites`        |   46470 | `3e91b9f72a951e879322951a7e2e4af2a41824ab307a76369665b8c517da189f` | `P0-001 (immutable deck)`     | No                  |
