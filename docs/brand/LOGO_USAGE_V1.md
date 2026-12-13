# Guía de Uso y Masters Vectoriales del Logotipo OAK (`D1-03`, v1)

## 1. Control documental

| Campo                     | Valor                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| Blocker cerrado           | `D1-03` (`BRAND_UX_CONTRACT.md` §6 y §15.1; `CONTRACT_FREEZE_V1.md` §3.2)                                |
| Paquete implementador     | `P2-007`                                                                                                 |
| Componente React asociado | `src/components/ui/OakLogo.tsx`                                                                          |
| Paleta permitida          | Exclusivamente tokens de `docs/brand/tokens.oak.v1.json` (`0` `#FFFFFF`, `0` `#000000`, `0` filtros CSS) |

## 2. Inventario oficial de masters SVG (`public/brand/**`)

| Archivo                               | ViewBox       | Uso obligatorio                                                                                                             | Colores exactos aplicados                                                                           |
| ------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `public/brand/oak-logo.svg`           | `0 0 232 64`  | Logotipo completo horizontal (símbolo + wordmark vectorial `OAK`) sobre fondos claros (`surface.canvas` / `surface.raised`) | `#12372A` (`oak.color.forest.700`), `#FF6B35` (`oak.color.orange.500`)                              |
| `public/brand/oak-mark.svg`           | `0 0 64 64`   | Isotipo autónomo sobre superficies claras (`surface.canvas`, `surface.raised`) y cabeceras compactas                        | `#12372A` (`oak.color.forest.700`), `#FF6B35` (`oak.color.orange.500`)                              |
| `public/brand/oak-mark-inverse.svg`   | `0 0 64 64`   | Isotipo nativo sobre superficies oscuras (`surface.brand` `#12372A`, `surface.inverse` `#08291F`) sin filtros CSS           | `#EADCC5` (`oak.color.cream.100`), `#FF6B35` (`oak.color.orange.500`)                               |
| `public/brand/favicon.svg`            | `0 0 32 32`   | Icono de navegador y aplicación web                                                                                         | `#08291F` (`forest.950`), `#EADCC5` (`cream.100`), `#FF6B35` (`orange.500`), `#B7F34A` (`lime.400`) |
| `public/brand/topography-pattern.svg` | `0 0 400 240` | Motivo decorativo topográfico secundario (`aria-hidden="true"`) y respaldo visual cuando falta fotografía (`D1-12`)         | `#12372A` con `stroke-opacity="0.18"` (`oak.color.line`)                                            |

Además, `src/components/ui/OakLogo.tsx` expone variantes vectoriales inline (`primary`, `inverse`, `mono-dark`, `mono-light`) para formatos `full` (símbolo + wordmark) y `mark` (símbolo), garantizando cero filtros CSS y cero dependencias externas.

## 3. Área de respeto y tamaños mínimos

1. **Área de respeto (_clear space_):** alrededor del logotipo completo y del isotipo debe mantenerse un margen mínimo libre equivalente a **`0.5 × altura` del símbolo O** (por ejemplo, `16 px` de margen para un logotipo de `32 px` de altura).
2. **Tamaño mínimo digital:**
   - Logotipo completo (`oak-logo.svg` / `OakLogo variant="full"`): altura mínima **`24 px`** (anchura proporcional `87 px`).
   - Símbolo (`oak-mark.svg` / `OakLogo variant="mark"`): altura y anchura mínima **`20 x 20 px`**.
   - Favicon (`favicon.svg`): validado desde **`16 x 16 px`**.
3. **Tamaño mínimo impreso:** logotipo completo `>= 15 mm` de altura; isotipo `>= 8 mm`.

## 4. Fondos permitidos y contraste

| Variante                          | Fondos permitidos                                                     | Fondos prohibidos                                                                     |
| --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `primary` (`#12372A` + `#FF6B35`) | `surface.canvas` (`#E3D4BB`), `surface.raised` (`#EADCC5`)            | `surface.brand`, `surface.inverse`, `action.primary.background`, `oak.color.lime.400` |
| `inverse` (`#EADCC5` + `#FF6B35`) | `surface.brand` (`#12372A`), `surface.inverse` (`#08291F`)            | `surface.canvas`, `surface.raised`, `action.primary.background`                       |
| `mono-dark` (`#12372A`)           | `surface.canvas`, `surface.raised`, `progress.background` (`#B7F34A`) | Superficies oscuras (`#12372A`, `#08291F`)                                            |
| `mono-light` (`#EADCC5`)          | `surface.brand` (`#12372A`), `surface.inverse` (`#08291F`)            | Superficies claras (`#E3D4BB`, `#EADCC5`)                                             |

## 5. Usos prohibidos (_misuse_)

- **Prohibido** aplicar filtros CSS (`filter: invert(...)`, `brightness(...)`, `grayscale(...)`) para fabricar variantes inversas o monocromas.
- **Prohibido** copiar `sites/**/oak-logo.png` (PNG raster de `953 KB`) o los activos de presentación de `sites/**` en rutas de producción.
- **Prohibido** deformar la relación de aspecto, rotar el arco naranja del siguiente tramo o recolorear trazos con `#FFFFFF` o `#000000`.
- **Prohibido** colocar `topography-pattern.svg` como mapa funcional o por encima del texto impidiendo contraste `>= 4.5:1`.
- **Prohibido** aceptar ficheros `.svg` en subidas `EventMedia` de organizadores (`SEC-CTRL-13`).

## 6. Titularidad y licencia

Todos los ficheros SVG bajo `public/brand/**` son activos vectoriales propios creados para la plataforma OAK conforme a `BRAND_UX_CONTRACT.md` §6 y `CONTRACT_FREEZE_V1.md` §3.2 (`D1-03`).
