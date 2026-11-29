# Guía de Recorrido y Validación Gate D1 del Prototipo Navegable (`P1-007`) — OAK

## 1. Control documental y gobernanza (`D0` cerrado vs `D1` abierto)

| Campo                  | Valor                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paquete origen         | `P1-007` (Fase 1 — Prototipo navegable responsive pre-D1)                                                                                                                                                                                                     |
| Owner UX y Marca       | `ux-brand`                                                                                                                                                                                                                                                    |
| Artefacto ejecutable   | `docs/brand/prototype/{index.html,styles.css,prototype.js}`                                                                                                                                                                                                   |
| Alcance congelado `D0` | `APPROVED` (`2026-11-20`, `docs/agentic/DECISION_LOG.md`)                                                                                                                                                                                                     |
| Estado Gate `D1`       | **`PENDING_D1_APPROVAL`** (`D1-01..D1-14`, decisión del usuario en **`P1-012`**)                                                                                                                                                                              |
| Fuentes consumidas     | `FUNCTIONAL_ACCEPTANCE_CRITERIA.md` (§3.1 `F1..F7` y §3.3 `D1`), `INFORMATION_ARCHITECTURE_AND_ROUTES.md` (`P1-004`), `tokens.oak.v1.json` (`P1-005`), `COMPONENT_AND_STATE_INVENTORY.md` (`P1-006`), `CONTRAST_MATRIX.md` y `data/fixtures/oak-seed.v1.json` |

> **Regla de no auto-aprobación (`BR-01`):** Este prototipo es un demostrador interactivo estático para que el usuario validador evalúe las decisiones abiertas `D1-01..D1-14` en `P1-012` antes de congelar contratos (`P1-013`) o construir código productivo Next.js (`src/**`). Ninguna opción por defecto queda aprobada automáticamente.

---

## 2. Cómo abrir localmente el prototipo en un comando

El prototipo es `100 %` estático (`HTML5 + CSS3 + ES2022`), autocontenido, sin dependencias de red externas (`0` llamadas a Google Fonts CDN, `0` assets externos) y compatible con CSP estricta (`default-src 'self'`).

### Opción recomendada (Node.js del repositorio en `127.0.0.1`)

Desde la raíz del repositorio:

```powershell
node -e 'import("node:http").then((http)=>{import("node:fs").then((fs)=>{import("node:path").then((path)=>{const root=path.resolve("docs/brand/prototype");const mime=new Map([[".html","text/html; charset=utf-8"],[".css","text/css; charset=utf-8"],[".js","application/javascript; charset=utf-8"]]);const srv=http.createServer((req,res)=>{const clean=(req.url||"/").split("?")[0];const target=path.resolve(root,clean==="/"?"index.html":clean.replace(/^\/+/,""));if(!target.startsWith(root)||!fs.existsSync(target)){res.writeHead(404);res.end("Not found");return;}res.writeHead(200,{"Content-Type":mime.get(path.extname(target))||"application/octet-stream"});fs.createReadStream(target).pipe(res);});srv.listen(4173,"127.0.0.1",()=>console.log("OAK Prototype en http://127.0.0.1:4173/#/"));});});});'
```

Abre `http://127.0.0.1:4173/#/` en Google Chrome, Edge, Firefox o Safari.

### Uso del `Simulador D1` integrado

En la franja superior (`Control de simulación y estado D1`) dispones de:

1. **Botón `Checklist D1 (14)`:** abre el modal accesible (`Escape` / trampa de foco) con el estado `PENDING_D1_APPROVAL` de `D1-01..D1-14`.
2. **Botón `Simulador D1`:** permite conmutar en tiempo real:
   - **Rol activo en sesión:** `ANONYMOUS`, `ATHLETE_HISTORY` (`Sofía Molina (Demo)`), `ATHLETE_NEW` (`Lucas Herrero (Demo)`), `ORG_OWNER` (`Carmen Ortega`, Org 1), `ORG_VIEWER` (`Irene Pardo`, Org 2 solo lectura), `ORG_REVOKED` (`Raúl Blanco`, 403 en `/pro`) y `ADMIN_MFA` (`Soporte OAK (Demo Admin)`).
   - **Estado de contenido (`§11.4`):** `normal`, `loading`, `delayed`, `empty`, `filtered-empty`, `partial` (fallback topográfico `D1-12`), `stale`, `error` (`Reintentar`), `403`, `404` y `offline`.
   - **Simulación de cupo:** `auto` (seed real), `disponible`, `ultimas` (`1` plaza), `agotado` (`0` plazas) y `cerrado` (`CLOSED`).
   - **Resultado pago Stripe test:** `CONFIRMED`, `PENDING_PAYMENT`, `FAILED` y `409_LAST_SLOT`.

---

## 3. Recorrido guiado paso a paso para validación `D1` (`F1..F7` + `AC-J02-04`)

### `F1` · Descubrimiento y filtros responsive (`J01`: `AC-J01-01..06`)

1. **Portada `#/`:**
   - Verifica la promesa maestra (`D1-06`: `Your next challenge starts here.` / `Overcome. Achieve. Keep going.`) sobre `surface.inverse` (`#08291F`) con fondo topográfico SVG (`D1-12`), `SearchBar` determinista con `<label>` visible (`Nombre del reto o zona`, `Disciplina`, `Ubicación en Madrid` con la lista blanca de `55` municipios) y botón `Buscar retos`.
   - Comprueba que solo aparecen eventos `PUBLISHED` futuros/abiertos de `oak-seed.v1.json` (cero `DRAFT`, `CLOSED`, `CANCELLED` o `COMPLETED`).
2. **Catálogo `#/explorar`:**
   - En `1200x800` / `1440x900`, valida el panel lateral permanente de filtros (`Disciplina`, `Municipio`, `Distancia`, `Nivel`, `Desnivel mínimo`, rango de fechas con validación inline si `fechaDesde > fechaHasta` y `Ordenación determinista`).
   - En `320x568` / `390x844`, pulsa `Abrir filtros` (`>= 48x48 px`) para abrir el _bottom sheet_ modal (`MobileBottomSheet`), tabula internamente (trampa de foco) y cierra con `Escape` comprobando que el foco regresa a `Abrir filtros`.
   - Aplica filtros (ej. `disciplina=trail`, `nivel=MEDIO`), comprueba los chips eliminables (`Quitar filtro ...`) y cambia el `Simulador D1` a `loading`, `delayed`, `filtered-empty` (`Limpiar filtros`) y `error` (`Reintentar`).

### `F2` · Ficha de decisión, cupos y Favoritos con `returnTo` (`J02`: `AC-J02-01..05`)

1. **Continuidad `ANONYMOUS` en Favoritos (`AC-J02-04`):**
   - Con rol `ANONYMOUS` en `#/explorar?disciplina=trail&nivel=MEDIO`, pulsa `Guardar reto` sobre `Trail Puentes Viejas`.
   - Comprueba la redirección hacia `#/entrar?returnTo=...` conservando los filtros e intención `intent=fav`.
   - Inicia sesión con `Entrar como Sofía Molina (con historial)` y verifica el regreso exacto a `#/explorar?disciplina=trail&nivel=MEDIO` con `Reto guardado en favoritos` y los filtros intactos.
2. **Ficha completa y estados de cupo (`#/retos/:slug`):**
   - Abre `#/retos/trail-puentes-viejas-lozoya`: toda la información de decisión (fechas `Europe/Madrid`, lugar, distancia/desnivel, precio desde en `EUR`, qué incluye, reglamento, seguridad, cancelación `D1-08` y contacto `@oak-demo.invalid`) aparece antes del CTA. En `320x568` / `390x844`, la comparativa de modalidades transforma la `<table>` de escritorio en tarjetas `<dl>` sin scroll horizontal.
   - Abre `#/retos/subida-la-najarra-miraflores`: muestra badge `Última plaza disponible` (`remainingSpots = 1`).
   - Abre `#/retos/circular-monte-abantos-escorial`: muestra badge `Plazas agotadas`, CTA deshabilitado programáticamente (`disabled` + borde discontinuo) sin lista de espera ni dorsal digital, y enlace alternativo `Explorar otras pruebas abiertas`.
   - Abre `#/retos/10k-parque-central-tres-cantos`: muestra `Inscripciones cerradas`.
   - Navega a `#/retos/kilometro-vertical-barranca-navacerrada` como `ANONYMOUS` o `ATHLETE`: devuelve vista `404` anti-enumeración (`No hemos encontrado esa página`).

### `F3` · Acceso, perfil sin documento sensible y RGPD (`J03`: `AC-J03-01..05`)

1. **Acceso, alta y recuperación (`#/entrar`, `#/registro`, `#/recuperar-acceso`):**
   - Prueba el envío vacío para activar `FormErrorSummary` con enlaces de salto a cada `<input>` inválido (`aria-describedby`).
   - Prueba `Mostrar contraseña` (`aria-pressed`) y comprueba el copy no enumerador en `#/recuperar-acceso`.
   - Prueba protección anti-_open redirect_: navega a `#/entrar?returnTo=https://sitio-externo.invalid` y comprueba el aviso de bloqueo fail-closed.
2. **Perfil y derechos RGPD (`#/perfil`):**
   - Autenticado como `Sofía Molina (Demo)`, verifica la etiqueta explícita `blocked_by_D1_09` (cero campos de DNI/NIE/pasaporte o salud), añade un consentimiento opcional `ConsentRecord` append-only y abre los diálogos modales de `Exportar mis datos (JSON)` y `Solicitar borrado de cuenta` (verificando cierre con `Escape` y protección de último `ORG_OWNER`).

### `F4` · Wizard de inscripción en 4 etapas y estados de pago test (`J04`: `AC-J04-01..08`, `D1-08`)

1. **Guardia secuencial (`AC-J04-01`):**
   - Autenticado como `Lucas Herrero (Demo)`, intenta ir directo a `#/inscripciones/40000000-0000-4000-8000-000000000001/pago`: redirige automáticamente a la etapa `1` (`modalidad`).
2. **Flujo de pago test (`Trail Puentes Viejas` -> `modalidad` -> `datos` -> `revision` -> `pago` -> `resultado`):**
   - Selecciona modalidad, comprueba el desglose `EUR` en `<dl>` (`base + gestión = total`), avanza a `datos` (precarga revisable desde perfil sin DNI), acepta reglamento en `revision` (casillas sin premarcar) y llega a `pago` (`Stripe Hosted Checkout modo test`, reserva `15 min`, `0` campos de tarjeta almacenados por OAK).
   - Prueba `CONFIRMED`, `PENDING_PAYMENT` (con botón `Actualizar estado`), `FAILED` (`Reintentar pago` incrementando `attempt`), `409_LAST_SLOT` (alerta `409` sin cobro) y consulta `#/inscripciones/40000000-0000-4000-8000-000000000001/resultado?status=success` tras fallo para comprobar que los query params manipulados se ignoran (`NT-16`).
3. **Inscripción gratuita (`0,00 EUR`):**
   - Repite el flujo sobre `#/retos/encuentro-atletico-henares-alcala`: muestra `Inscripción gratuita (0,00 EUR) — No se solicitará tarjeta` y botón `Confirmar inscripción gratuita (0,00 EUR)`.

### `F5` · Continuidad del deportista sin presión competitiva (`J05`: `AC-J05-01..05`)

1. **`#/mis-retos` y `#/mis-retos/favoritos` (`D1-07`):**
   - Con `Sofía Molina (Demo)`: visualiza tarjeta de próximo reto con cuenta atrás en `Europe/Madrid`, `Referencia de inscripción: OAK-DEMO-2027-0003` (sin dorsal digital ni QR), separación de `CONFIRMED`, `PENDING_PAYMENT`, `DRAFT` (`Continuar inscripción`), `CANCELLED`/`REFUNDED`, y pestaña dedicada `Favoritos` en `#/mis-retos/favoritos` manteniendo `Mis retos` activo en la barra primaria.
   - Con `Lucas Herrero (Demo)`: visualiza el _empty state_ alentador (`Tu primer reto empieza aquí`, sin reproches) con CTA `Explorar retos en Madrid`.
2. **`#/trayectoria`:**
   - Con `Sofía Molina (Demo)`: `2` retos completados, `29 km` acumulados, `2` localidades de Madrid (`Manzanares el Real`, `Colmenar Viejo`), derivados exclusivamente de `CONFIRMED` + `COMPLETED` con explicación textual clara y cero niveles, rankings, insignias o wearables.

### `F6` · Workspace organizador `/pro` (`J06`–`J07`: `AC-J06-01..06`, `AC-J07-01..05`)

1. **Invitación cerrada y RBAC (`#/pro/invitacion`, `#/pro`):**
   - Prueba `#/pro/invitacion` (canje único o `410` expirado) y el rechazo `403` para `ORG_REVOKED` / `ATHLETE`.
   - Como `ORG_OWNER` (`Carmen Ortega`, Org 1): revisa KPIs reconciliados en modo `test`, crea un borrador en `#/pro/eventos/nuevo` (prueba que `.svg` es rechazado en `MediaUploadField` y el checklist bloquea `422` si falta reglamento), prueba bloqueo `409` al reducir cupo por debajo de `reservedCount`, exporta participantes CSV neutralizados (`'=CMD(demo)`), previsualiza/envía briefing en `Resend sandbox` con reintento idempotente, y revisa gráficos `viz.*` (`D1-05`) en `#/pro/eventos/40000000-0000-4000-8000-000000000001/analitica`.
   - Como `ORG_VIEWER` (`Irene Pardo`, Org 2): comprueba que `Crear nuevo evento`, edición, exportación CSV y envío de briefing están ocultos/bloqueados (`403` si accede a `#/pro/eventos/nuevo`), y que consultar un evento de `Org 1` responde `403`/`404`.

### `F7` · Soporte mínimo auditable (`J08`: `AC-J08-01..04`)

1. **Ruta oculta `#/soporte` (`D1-07`):**
   - Verifica que `#/soporte` no aparece en ninguna barra de navegación de deportista ni de `/pro`.
   - Con cualquier rol distinto a `ADMIN + MFA`: devuelve `403`.
   - Con `ADMIN_MFA`: introduce `OAK-DEMO-2027-0003` o `OAK-DEMO-2027-0005` + `reason` obligatorio (sin PII), comprueba que los comodines (`%`) o correos (`@`) se rechazan, los importes y estados de pago aparecen en modo **solo lectura** y existe `0` control de impersonación.

---

## 4. Matriz `F1..F7` × `5` viewports, `zoom 200 %` y `reduced-motion`

| Flujo / Ruta clave                               | `320x568` (Mobile)                                                                      | `390x844` (Mobile)                          | `768x1024` (Tablet)                                   | `1200x800` (Desktop)                                       | `1440x900` (Desktop)                   | `zoom 200 %` y `reduced-motion`                |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------- | ---------------------------------------------- |
| `F1` `#/` y `#/explorar`                         | `0` overflow; nav inferior `4` ítems `>= 48x48`; filtros en _bottom sheet_ con `Escape` | Idem + chips removibles apilados sin solape | Nav superior `4` ítems; trigger modal filtros legible | Panel filtros lateral visible (`320px`); `3` cols tarjetas | Lienzo `1320px` máx. + `48px` padding  | Reflow sin scroll horizontal; shimmer detenido |
| `F2` `#/retos/:slug`                             | Comparativa en tarjetas `<dl>` sin scroll 2D; CTA y favorito `>= 48x48`                 | Tarjetas `<dl>` + barra ficha clara         | Tabla `<table>` semántica `8` cols                    | Tabla completa + ficha estructurada                        | Jerarquía plena antes del CTA          | Lectura lineal limpia; `0` solapamiento        |
| `F3` `#/entrar`, `#/perfil`                      | Formularios `1` col; labels visibles; modales RGPD scrollables `85dvh`                  | Idem + teclado táctil cómodo                | Rejilla `2` cols en perfil                            | Rejilla `2` cols + RGPD estructurado                       | Espaciado amplio; `0` campos DNI/salud | `FormErrorSummary` visible sin cortes          |
| `F4` `#/inscripciones/:id/*`                     | Nav inferior oculta; stepper `1..4` apilado; resumen `EUR` legible                      | Nav inferior oculta; CTA libre              | Stepper horizontal `4` cols                           | Layout `2` cols con resumen `EUR` fijo                     | Layout completo `1320px`               | Barra progreso estática en reduced-motion      |
| `F5` `#/mis-retos`, `/favoritos`, `/trayectoria` | Subnavegación `Inscripciones` / `Favoritos` sin recorte; `3` métricas apiladas          | Tarjetas de inscripción y favoritos         | Rejilla `2` / `3` cols                                | Rejilla `3` cols en `/trayectoria`                         | Jerarquía completa sin gamificación    | Transiciones a `0 ms`                          |
| `F6` `#/pro/**`                                  | Barra móvil + cajón `Menú organizador`; tablas convertidas a `<dl>`                     | Cajón + tarjetas `<dl>`                     | Cajón + `<table>` horizontal controlada               | Barra lateral fija `5` ítems (`270px`)                     | Workspace completo `12` cols           | Gráficos con leyenda textual accesible         |
| `F7` `#/soporte`                                 | Formulario `1` col + detalle `<dl>`                                                     | Formulario + resultado solo lectura         | Tarjeta centrada legible                              | Formulario + resultado auditado                            | Contenedor limpio oculto de nav        | `0` overflow horizontal                        |

---

## 5. Listado íntegro `PENDING_D1_APPROVAL` (`D1-01..D1-14`)

| ID `D1` | Qué propone el prototipo para validación en `P1-012`                                                             | Dónde comprobarlo en el prototipo                                                |
| ------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `D1-01` | Reglas de voz OAK, tono alentador sin culpa ni escasez falsa                                                     | Toda la UI + modal `Checklist D1 (14)`                                           |
| `D1-02` | Tokens `tokens.oak.v1.json` (escala, radios, elevación, bordes `border.control.*` vs `oak.color.line`)           | `styles.css` y todas las tarjetas/formularios                                    |
| `D1-03` | Símbolo topográfico O + segmento naranja en cabecera como referencia provisional                                 | Cabecera superior `.oak-brand-link`                                              |
| `D1-04` | Tipografía `Sora`/`Inter` con fallback local sin peticiones a Google Fonts CDN                                   | `styles.css` (cero `<link>` externos)                                            |
| `D1-05` | Colores semánticos `status.{success,warning,danger,disabled}.*` y `viz.*` siempre con icono SVG + texto          | Badges/alertas (`F-12`, `F-13`) y `#/pro/.../analitica`                          |
| `D1-06` | Interfaz `100 % es-ES` conservando provisionalmente promesa y firma en inglés en `#/`                            | Hero principal de `#/`                                                           |
| `D1-07` | Barra primaria de `4` ítems, `/mis-retos/favoritos`, `/perfil` en cuenta, `/pro` condicional y `/soporte` oculto | Barra superior, barra móvil, `#/mis-retos/favoritos`, `#/soporte`                |
| `D1-08` | Wizard de `4` etapas + Stripe Hosted Checkout modo `test` + políticas de cancelación en ficha                    | `#/retos/:slug` y `#/inscripciones/:eventId/*`                                   |
| `D1-09` | Mantenimiento de `blocked_by_D1_09` (sin DNI/NIE/pasaporte ni datos clínicos)                                    | `#/registro`, `#/perfil`, `#/inscripciones/.../datos`, `#/pro/.../participantes` |
| `D1-10` | Campos de ficha, checklist de publicación, operativa `/pro` y restricción CSV de `ORG_VIEWER`                    | `#/retos/:slug` y `#/pro/**`                                                     |
| `D1-11` | Inventario de `16` familias, estados `9+9+9` e iconos SVG (`viewBox="0 0 24 24"`) sin Unicode                    | `prototype.js` (`createIcon`) + `Simulador D1`                                   |
| `D1-12` | Uso de fallback topográfico SVG y rechazo de `.svg` subidos en `EventMedia`                                      | Tarjetas de eventos, `#/` hero y `#/pro/eventos/nuevo`                           |
| `D1-13` | Plan de verificación WCAG 2.2 AA (`axe-core`, `5` viewports, `200 %`, teclado y `reduced-motion`)                | `docs/evidence/W02/P1-007/playwright-a11y-report.json`                           |
| `D1-14` | Cobertura de rutas y estados base preparados para congelar baselines tras `D1`                                   | Todo el mapa de rutas hash + `Simulador D1`                                      |

---

## 6. Exclusiones `D0` y bloqueos `D1-09` verificados

- **Cero** mapa interactivo ni conmutador lista/mapa en `#/explorar` ni visor GPX en `#/retos/:slug`.
- **Cero** dorsal digital, QR check-in ni pase Wallet en `#/mis-retos`.
- **Cero** gamificación competitiva (niveles, insignias, pasaportes, rankings) ni integración con wearables ni red social.
- **Cero** recomendaciones algorítmicas opacas con IA ni campos de cupones promocionales.
- **Cero** autoalta abierta de organizadores ni impersonación silenciosa de cuentas en `#/soporte`.
- **Cero** campos `blocked_by_D1_09` (`DNI`, `NIE`, pasaporte, edad de menores o datos médicos/clínicos).
- **Cero** términos heredados prohibidos de `BANNED_DECK_TERMS`, `0` glifos Unicode usados como iconos, `0` `#FFFFFF`/`#000000` y `0` correos fuera de `.invalid`.
