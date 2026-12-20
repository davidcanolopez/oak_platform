import type { EventCapacityState } from "@/components/ui/StatusBadge";
import type { Discipline, EventLevel } from "@/modules/catalog";

export const HOME_EDITORIAL_PAGE_SIZE = 6;
export const HOME_PAGE_TITLE = "Inicio — Retos de trail y running en Madrid | OAK";
export const HOME_PAGE_DESCRIPTION =
  "Descubre retos de trail y running abiertos en la Comunidad de Madrid. Consulta fechas en Europe/Madrid, distancias, plazas disponibles e importe total en euros.";
export const HOME_MASTER_PROMISE = "Your next challenge starts here.";
export const HOME_BRAND_SIGNATURE = "Overcome. Achieve. Keep going.";
export const HOME_LOGIN_HREF = "/entrar?returnTo=%2F";
export const HOME_REGISTER_HREF = "/registro";

export interface DisciplineQuickLink {
  readonly discipline: Discipline;
  readonly label: string;
  readonly href: string;
  readonly icon: "meta-route" | "nav-trajectory";
}

export const HOME_DISCIPLINE_QUICK_LINKS: readonly DisciplineQuickLink[] = [
  {
    discipline: "trail",
    label: "Trail",
    href: "/explorar?disciplina=trail",
    icon: "meta-route",
  },
  {
    discipline: "running",
    label: "Running",
    href: "/explorar?disciplina=running",
    icon: "nav-trajectory",
  },
];

const MADRID_DATE_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DISTANCE_KM_FORMATTER = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const LEVEL_LABELS: Readonly<Record<EventLevel, string>> = {
  INICIACION: "Iniciación",
  MEDIO: "Medio",
  AVANZADO: "Avanzado",
};

const DISCIPLINE_LABELS: Readonly<Record<Discipline, string>> = {
  trail: "Trail",
  running: "Running",
};

/**
 * Formats a UTC ISO timestamp explicitly in Europe/Madrid local time for Spanish UI cards.
 */
export function formatEventDateMadrid(startsAtUtc: string): string {
  const parsed = new Date(startsAtUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha por confirmar (Europe/Madrid)";
  }
  return `${MADRID_DATE_FORMATTER.format(parsed)} (Europe/Madrid)`;
}

/**
 * Formats integer meter distances into a concise Spanish kilometer value or range.
 */
export function formatDistanceRangeLabel(minMeters: number, maxMeters: number): string {
  const safeMinKm = Math.max(0, minMeters) / 1000;
  const safeMaxKm = Math.max(safeMinKm, Math.max(0, maxMeters) / 1000);
  const minText = DISTANCE_KM_FORMATTER.format(safeMinKm);
  if (Math.abs(safeMaxKm - safeMinKm) < 0.05) {
    return `${minText} km`;
  }
  const maxText = DISTANCE_KM_FORMATTER.format(safeMaxKm);
  return `${minText}–${maxText} km`;
}

export function formatDisciplineLabel(discipline: Discipline): string {
  return discipline === "trail" ? DISCIPLINE_LABELS.trail : DISCIPLINE_LABELS.running;
}

export function formatLevelsLabel(levels: readonly EventLevel[]): string {
  if (levels.length === 0) {
    return "Por definir";
  }
  const labels = levels.map((level) => {
    switch (level) {
      case "INICIACION":
        return LEVEL_LABELS.INICIACION;
      case "MEDIO":
        return LEVEL_LABELS.MEDIO;
      case "AVANZADO":
        return LEVEL_LABELS.AVANZADO;
    }
  });
  return labels.join(" / ");
}

export function deriveCapacityState(totalRemainingSpots: number): EventCapacityState {
  if (totalRemainingSpots <= 0) {
    return "sold_out";
  }
  if (totalRemainingSpots === 1) {
    return "last_spot";
  }
  return "available";
}

/**
 * Returns a local same-origin image path only if it is safe for next/image rendering; otherwise undefined for SVG fallback.
 */
export function resolveSafeEventImageSrc(
  storagePath: string | null | undefined,
): string | undefined {
  if (!storagePath) {
    return undefined;
  }
  const trimmed = storagePath.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("..") ||
    trimmed.includes("\\")
  ) {
    return undefined;
  }
  return trimmed;
}

export function buildFavouriteAuthReturnHref(eventId: string): string {
  const safeTarget = encodeURIComponent(`/explorar?intent=fav&eventId=${eventId}`);
  return `/entrar?returnTo=${safeTarget}`;
}
