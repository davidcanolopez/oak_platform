# Registro de Licencias y Entrega Tipográfica Local (`D1-04`, v1)

## 1. Control documental y política de entrega

| Campo                    | Valor                                                                     |
| ------------------------ | ------------------------------------------------------------------------- |
| Blocker cerrado          | `D1-04` (`BRAND_UX_CONTRACT.md` §5 y §15.1; `CONTRACT_FREEZE_V1.md` §3.2) |
| Estrategia canónica      | `local-woff2-subsetted` (`tokens.oak.v1.json`)                            |
| Presupuesto máximo WOFF2 | `<= 120 KB` (`122,880 bytes` / `120,000 bytes`)                           |
| Peticiones CDN externas  | **`0`** (prohibidos `fonts.googleapis.com` y `fonts.gstatic.com`)         |
| Declaración CSS          | `@font-face` con `font-display: swap` en `src/styles/tokens.css`          |

## 2. Inventario exacto de binarios `.woff2` locales (`public/fonts/**`)

| Archivo local                                      | Familia y peso                         | Fuente oficial                                    | Licencia                                       |       Bytes | SHA-256                                                            |
| -------------------------------------------------- | -------------------------------------- | ------------------------------------------------- | ---------------------------------------------- | ----------: | ------------------------------------------------------------------ |
| `public/fonts/sora/sora-latin-600-normal.woff2`    | `Sora` `600` (`latin`)                 | `@fontsource/sora@5.3.1` (`sora-xor/sora-font`)   | SIL OFL 1.1 (`public/fonts/sora/OFL-1.1.txt`)  |     `15000` | `FA9AB76F30510AD92153C6D6D72D0508884B85E9F0148ABDFA963231B2A4845A` |
| `public/fonts/sora/sora-latin-700-normal.woff2`    | `Sora` `700` (`latin`)                 | `@fontsource/sora@5.3.1` (`sora-xor/sora-font`)   | SIL OFL 1.1 (`public/fonts/sora/OFL-1.1.txt`)  |     `15128` | `C3337A673C9BBBFE433091D3831714DD9A257951F16F41EB3FC650EC593CFAC2` |
| `public/fonts/inter/inter-latin-wght-normal.woff2` | `Inter` variable `400..800` (`latin`)  | `@fontsource-variable/inter@5.3.1` (`rsms/inter`) | SIL OFL 1.1 (`public/fonts/inter/OFL-1.1.txt`) |     `48256` | `3100E775E8616CD2611BEECFA23A4263D7037586789B43F035236A2E6FBD4C62` |
| **Total `.woff2`**                                 | **Sora (600, 700) + Inter (400..800)** | **Fontsource oficial**                            | **SIL OFL 1.1**                                | **`78384`** | **`76.55 KiB` (`<= 120 KB`)**                                      |

## 3. Justificación técnica del empaquetado (`<= 120 KB`)

- Los ficheros estáticos separados de `@fontsource/inter@5.3.1` para los pesos `400`, `500`, `600` y `700` (`23,664 + 24,272 + 24,452 + 24,356 = 96,744 bytes`) combinados con `@fontsource/sora@5.3.1` `600` + `700` (`30,128 bytes`) suman `126,872 bytes` (`123.90 KiB`), superando el límite de `120 KB`.
- El binario variable oficial `@fontsource-variable/inter@5.3.1` (`inter-latin-wght-normal.woff2`, `48,256 bytes`, licencia SIL OFL 1.1) cubre en un único `.woff2` todos los pesos permitidos de interfaz (`400`, `500`, `600`, `700` y `800`) con soporte completo del rango `latin` en español (`áéíóúüñÁÉÍÓÚÜÑ¿¡` y símbolo `€` `U+20AC`), reduciendo la transferencia total a **`78,384 bytes` (`76.55 KiB`)** sin recorte manual destructivo de glifos.
- Queda **prohibido** usar el peso sintetizado `650` y cualquier tamaño de fuente `< 12 px`.

## 4. Textos legales de licencia conservados en el repositorio

- `public/fonts/sora/OFL-1.1.txt` — Copia íntegra de la licencia SIL Open Font License Version 1.1 de The Sora Project Authors (`4,382 bytes`, SHA-256 `1EC9623D38C445EB4DFE5FCC783E0F0EE728CC97CA157CE1F8CB2B3BF9D9B0D9`).
- `public/fonts/inter/OFL-1.1.txt` — Copia íntegra de la licencia SIL Open Font License Version 1.1 de The Inter Project Authors (`4,477 bytes`, SHA-256 `3B0A5FCA3D17942CDE889069889DEDBBBD075E9B599968C82A95F4D944E9B345`).
