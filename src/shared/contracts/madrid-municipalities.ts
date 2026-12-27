export interface MadridMunicipalityEntry {
  readonly normalized: string;
  readonly label: string;
}

export const MADRID_MUNICIPALITIES = [
  { normalized: "alcala de henares", label: "Alcalá de Henares" },
  { normalized: "alcobendas", label: "Alcobendas" },
  { normalized: "alcorcon", label: "Alcorcón" },
  { normalized: "alpedrete", label: "Alpedrete" },
  { normalized: "aranjuez", label: "Aranjuez" },
  { normalized: "arganda del rey", label: "Arganda del Rey" },
  { normalized: "becerril de la sierra", label: "Becerril de la Sierra" },
  { normalized: "boadilla del monte", label: "Boadilla del Monte" },
  { normalized: "buitrago del lozoya", label: "Buitrago del Lozoya" },
  { normalized: "bustarviejo", label: "Bustarviejo" },
  { normalized: "cercedilla", label: "Cercedilla" },
  { normalized: "chinchon", label: "Chinchón" },
  { normalized: "ciempozuelos", label: "Ciempozuelos" },
  { normalized: "collado mediano", label: "Collado Mediano" },
  { normalized: "collado villalba", label: "Collado Villalba" },
  { normalized: "colmenar viejo", label: "Colmenar Viejo" },
  { normalized: "coslada", label: "Coslada" },
  { normalized: "el boalo", label: "El Boalo" },
  { normalized: "el escorial", label: "El Escorial" },
  { normalized: "fuenlabrada", label: "Fuenlabrada" },
  { normalized: "galapagar", label: "Galapagar" },
  { normalized: "getafe", label: "Getafe" },
  { normalized: "guadarrama", label: "Guadarrama" },
  { normalized: "hoyo de manzanares", label: "Hoyo de Manzanares" },
  { normalized: "las rozas de madrid", label: "Las Rozas de Madrid" },
  { normalized: "leganes", label: "Leganés" },
  { normalized: "los molinos", label: "Los Molinos" },
  { normalized: "lozoya", label: "Lozoya" },
  { normalized: "madrid", label: "Madrid" },
  { normalized: "majadahonda", label: "Majadahonda" },
  { normalized: "manzanares el real", label: "Manzanares el Real" },
  { normalized: "mejorada del campo", label: "Mejorada del Campo" },
  { normalized: "miraflores de la sierra", label: "Miraflores de la Sierra" },
  { normalized: "moralzarzal", label: "Moralzarzal" },
  { normalized: "mostoles", label: "Móstoles" },
  { normalized: "navacerrada", label: "Navacerrada" },
  { normalized: "navalcarnero", label: "Navalcarnero" },
  { normalized: "paracuellos de jarama", label: "Paracuellos de Jarama" },
  { normalized: "parla", label: "Parla" },
  { normalized: "patones", label: "Patones" },
  { normalized: "pinto", label: "Pinto" },
  { normalized: "pozuelo de alarcon", label: "Pozuelo de Alarcón" },
  { normalized: "rascafria", label: "Rascafría" },
  { normalized: "rivas-vaciamadrid", label: "Rivas-Vaciamadrid" },
  { normalized: "san lorenzo de el escorial", label: "San Lorenzo de El Escorial" },
  { normalized: "san martin de valdeiglesias", label: "San Martín de Valdeiglesias" },
  { normalized: "san sebastian de los reyes", label: "San Sebastián de los Reyes" },
  { normalized: "soto del real", label: "Soto del Real" },
  { normalized: "torrejon de ardoz", label: "Torrejón de Ardoz" },
  { normalized: "torrelodones", label: "Torrelodones" },
  { normalized: "tres cantos", label: "Tres Cantos" },
  { normalized: "valdemorillo", label: "Valdemorillo" },
  { normalized: "valdemoro", label: "Valdemoro" },
  { normalized: "villanueva de la canada", label: "Villanueva de la Cañada" },
  { normalized: "villaviciosa de odon", label: "Villaviciosa de Odón" },
] as const satisfies readonly MadridMunicipalityEntry[];

export type MadridMunicipalityNormalized = (typeof MADRID_MUNICIPALITIES)[number]["normalized"];

export const MADRID_MUNICIPALITIES_NORMALIZED: readonly MadridMunicipalityNormalized[] =
  MADRID_MUNICIPALITIES.map((entry) => entry.normalized);

export const MADRID_MUNICIPALITY_LABELS: Readonly<Record<MadridMunicipalityNormalized, string>> =
  Object.fromEntries(
    MADRID_MUNICIPALITIES.map((entry) => [entry.normalized, entry.label]),
  ) as Readonly<Record<MadridMunicipalityNormalized, string>>;

export interface MadridMunicipalityOption {
  readonly value: MadridMunicipalityNormalized;
  readonly label: string;
}

export const MADRID_MUNICIPALITY_OPTIONS: readonly MadridMunicipalityOption[] =
  MADRID_MUNICIPALITIES.map((entry) => ({
    value: entry.normalized,
    label: entry.label,
  }));

const MADRID_MUNICIPALITIES_SET: ReadonlySet<string> = new Set<string>(
  MADRID_MUNICIPALITIES_NORMALIZED,
);

const MADRID_MUNICIPALITY_LABEL_MAP: ReadonlyMap<string, string> = new Map<string, string>(
  MADRID_MUNICIPALITIES.map((entry) => [entry.normalized, entry.label]),
);

export function normalizeMadridMunicipalityText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function normalizeMadridMunicipality(value: string): MadridMunicipalityNormalized | null {
  const normalized = normalizeMadridMunicipalityText(value);
  if (
    normalized.length < 3 ||
    normalized.length > 60 ||
    !MADRID_MUNICIPALITIES_SET.has(normalized)
  ) {
    return null;
  }
  return normalized as MadridMunicipalityNormalized;
}

export function isValidMadridMunicipality(value: string): boolean {
  return normalizeMadridMunicipality(value) !== null;
}

export function formatMadridMunicipalityLabel(value: string): string {
  const normalized = normalizeMadridMunicipalityText(value);
  return MADRID_MUNICIPALITY_LABEL_MAP.get(normalized) ?? value;
}
