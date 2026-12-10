# OAK Decision Log

This file records only decisions that change product scope, user experience, legal exposure, cost or production risk. Technical implementation choices belong in ADRs.

| ID | Decision | Recommended default | Status | Approved by | Date | Evidence or notes |
| --- | --- | --- | --- | --- | --- | --- |
| D0 | MVP beachhead and commercial scope | Trail and running events in the Community of Madrid; athlete plus organizer; Stripe test mode; no real-money production launch | APPROVED | User (David) | 2026-11-20 | Aprobado íntegramente en sesión: beachhead Trail y Running en Comunidad de Madrid; Deportista + Organizador por invitación + Admin/Soporte auditable (AC-J08); web responsive es-ES; Stripe Checkout solo modo test (sin cobros reales ni payouts); Favoritos (AC-J02-04) INCLUIDO en V1; exclusiones V1 confirmadas (apps nativas, wearables, IA/ML, cronometraje/GPX en directo, dorsal digital, multiidioma/multimoneda) |
| D1 | Brand and UX contract | Spanish-first UI; canonical OAK tokens; unified IA; registration includes an explicit payment step; map and digital bib deferred | APPROVED | User (David) | 2026-12-04 | Aprobado íntegramente en sesión ("ok a todo", P1-012, D1-01..D1-14): contrato BRAND_UX_CONTRACT.md y owners aprobados (D1-01); tokens canónicos tokens.oak.v1.json (D1-02/D1-05) con oak.color.muted.700 (#4D6258) restringido a surface.raised (cream.100, 4.8515:1) y texto no denso (prohibido texto denso/pequeño sobre sand.300); política Sora/Inter local-woff2-subsetted sin Google Fonts CDN + respaldo SVG local (D1-04/D1-12), quedando pendientes masters SVG (D1-03), binarios .woff2/licencias (D1-04) y fotografía definitiva (D1-12) antes de UI de producción P2-007; idioma UI es-ES con promesa maestra "Your next challenge starts here." y firma "Overcome. Achieve. Keep going." preservadas en inglés en / (D1-06); barra primaria 4 ítems + /perfil + /pro restringido a ACTIVE + /pro/invitacion + Favoritos en /mis-retos/favoritos + consola oculta /soporte (D1-07); inscripción en 4 etapas + resultado durable con Stripe Hosted Checkout modo test y 0 EUR (D1-08); bloqueo blocked_by_D1_09 activo (422 POLICY_LOCKED_BY_D1_09, cero DNI/menores/salud) (D1-09); campos operativos /retos y /pro con ORG_VIEWER en solo lectura (403 CSV/briefing) (D1-10); inventario 16 familias + iconos SVG sin glifos Unicode (D1-11); plan WCAG 2.2 AA (D1-13) y regresión visual en 5 viewports + zoom 200 % (D1-14), respaldado por prototipo P1-007 (master @ 5beccb1 / docs/evidence/W02/P1-007/playwright-a11y-report.json: 0 violaciones axe-core, 0 overflow) |
| D2 | Beta acceptance | Approve staging after scripted UAT with athlete and organizer demo accounts | PENDING | - | - | Requires G6 PASS |
| D3 | Production release | Authorize only the immutable candidate recommended by the Guardian after G0-G6 and D2; the Guardian closes G7 after deployment smoke and observation | PENDING | - | - | Real payments remain disabled until separately authorized; requires release manifest and rollback rehearsal |

## Decision rules

- The Orchestrator proposes a recommendation, alternatives and consequences.
- The Release Guardian confirms that the artifact is testable before requesting validation.
- A user decision must be written here before dependent work starts.
- Silence is not approval. Technical defaults that do not affect the four categories above may be recorded in an ADR and executed autonomously.

