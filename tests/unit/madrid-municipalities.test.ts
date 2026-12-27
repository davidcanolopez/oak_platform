import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isValidMadridMunicipality as athleteIsValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED as ATHLETE_MUNICIPALITIES,
  normalizeAthleteText,
} from "@/modules/athlete/domain/athlete-profile";
import {
  isValidMadridMunicipality as catalogIsValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED as CATALOG_MUNICIPALITIES,
  normalizeCatalogMunicipality,
  normalizeCatalogText,
} from "@/modules/catalog/domain/catalog";
import {
  formatMadridMunicipalityLabel,
  isValidMadridMunicipality,
  MADRID_MUNICIPALITIES,
  MADRID_MUNICIPALITIES_NORMALIZED,
  MADRID_MUNICIPALITY_LABELS,
  MADRID_MUNICIPALITY_OPTIONS,
  normalizeMadridMunicipality,
  normalizeMadridMunicipalityText,
} from "@/shared/contracts/madrid-municipalities";

describe("shared/contracts/madrid-municipalities single source of truth (AMB-P407-02)", () => {
  it("contains pure TypeScript with zero imports or environment dependencies", () => {
    const filePath = path.resolve(process.cwd(), "src/shared/contracts/madrid-municipalities.ts");
    const source = fs.readFileSync(filePath, "utf8");
    expect(source).not.toMatch(/^\s*import\s+/m);
    expect(source).not.toMatch(/\brequire\s*\(/);
    expect(source).not.toContain("process.env");
  });

  it("matches oak-api.v1.json x-oak-allowlist-normalized (55 entries) and catalog-format.ts labels 1:1", () => {
    const openApiPath = path.resolve(process.cwd(), "docs/architecture/contracts/oak-api.v1.json");
    const openApi = JSON.parse(fs.readFileSync(openApiPath, "utf8")) as {
      components: {
        schemas: {
          MadridMunicipality: {
            "x-oak-allowlist-count": number;
            "x-oak-allowlist-normalized": string[];
          };
        };
      };
    };
    const specList = openApi.components.schemas.MadridMunicipality["x-oak-allowlist-normalized"];
    expect(openApi.components.schemas.MadridMunicipality["x-oak-allowlist-count"]).toBe(55);
    expect(MADRID_MUNICIPALITIES).toHaveLength(55);
    expect(MADRID_MUNICIPALITIES_NORMALIZED).toHaveLength(55);
    expect(MADRID_MUNICIPALITY_OPTIONS).toHaveLength(55);
    expect([...MADRID_MUNICIPALITIES_NORMALIZED]).toEqual(specList);

    const catalogFormatPath = path.resolve(
      process.cwd(),
      "src/components/catalog/catalog-format.ts",
    );
    const catalogFormatSource = fs.readFileSync(catalogFormatPath, "utf8");
    const mapBlockMatch = /const MUNICIPALITY_DISPLAY_MAP[\s\S]*?\n\]\);/.exec(catalogFormatSource);
    expect(mapBlockMatch).not.toBeNull();
    const mapMatches = [
      ...(mapBlockMatch?.[0] ?? "").matchAll(/^\s*\["([^"]+)",\s*"([^"]+)"\],$/gm),
    ].map((match) => ({
      normalized: match[1] ?? "",
      label: match[2] ?? "",
    }));
    expect(mapMatches).toHaveLength(55);
    expect([...MADRID_MUNICIPALITIES]).toEqual(mapMatches);

    expect(MADRID_MUNICIPALITY_OPTIONS).toEqual(
      MADRID_MUNICIPALITIES.map((entry) => ({
        value: entry.normalized,
        label: entry.label,
      })),
    );
    expect(Object.keys(MADRID_MUNICIPALITY_LABELS)).toEqual(specList);
    for (const entry of MADRID_MUNICIPALITIES) {
      expect(MADRID_MUNICIPALITY_LABELS[entry.normalized]).toBe(entry.label);
    }
  });

  it("validates, normalizes and formats all 55/55 municipalities and rejects invalid inputs", () => {
    for (const entry of MADRID_MUNICIPALITIES) {
      expect(normalizeMadridMunicipalityText(`  ${entry.label.toUpperCase()}  `)).toBe(
        entry.normalized,
      );
      expect(isValidMadridMunicipality(entry.normalized)).toBe(true);
      expect(isValidMadridMunicipality(entry.label)).toBe(true);
      expect(isValidMadridMunicipality(`  ${entry.label.toUpperCase()}  `)).toBe(true);
      expect(normalizeMadridMunicipality(entry.label)).toBe(entry.normalized);
      expect(normalizeMadridMunicipality(entry.normalized)).toBe(entry.normalized);
      expect(formatMadridMunicipalityLabel(entry.normalized)).toBe(entry.label);
      expect(formatMadridMunicipalityLabel(`  ${entry.label.toUpperCase()}  `)).toBe(entry.label);
    }

    const invalidCases = ["", "ab", "Barcelona", "Segovia", "Toledo", "a".repeat(61)];
    for (const invalid of invalidCases) {
      expect(isValidMadridMunicipality(invalid)).toBe(false);
      expect(normalizeMadridMunicipality(invalid)).toBeNull();
    }

    expect(formatMadridMunicipalityLabel("Barcelona")).toBe("Barcelona");
    expect(formatMadridMunicipalityLabel("  Desconocido  ")).toBe("  Desconocido  ");
  });

  it("reuses the exact canonical source from athlete-profile.ts and catalog.ts", () => {
    expect(ATHLETE_MUNICIPALITIES).toBe(MADRID_MUNICIPALITIES_NORMALIZED);
    expect(CATALOG_MUNICIPALITIES).toBe(MADRID_MUNICIPALITIES_NORMALIZED);
    expect(athleteIsValidMadridMunicipality).toBe(isValidMadridMunicipality);
    expect(catalogIsValidMadridMunicipality).toBe(isValidMadridMunicipality);
    expect(normalizeCatalogMunicipality).toBe(normalizeMadridMunicipality);

    expect(normalizeAthleteText("  Alcalá de Henares ")).toBe("alcala de henares");
    expect(normalizeCatalogText("  San Sebastián de los Reyes ")).toBe(
      "san sebastian de los reyes",
    );
    expect(normalizeCatalogMunicipality("Móstoles")).toBe("mostoles");
    expect(normalizeCatalogMunicipality("Bilbao")).toBeNull();
  });
});
