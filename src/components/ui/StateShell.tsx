"use client";

import type { ReactNode } from "react";
import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { OakLink } from "@/components/ui/OakLink";
import { SkeletonBlock } from "@/components/ui/SkeletonBlock";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";

export type StateShellKind =
  "loading" | "delayed" | "empty" | "filtered-empty" | "error" | "offline" | "403" | "404";

export interface StateShellProps {
  kind: StateShellKind;
  asPageShell?: boolean;
  title?: string;
  description?: string;
  onRetry?: () => void;
  onClearFilters?: () => void;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  skeletonVariant?: "card" | "row" | "text";
  skeletonCount?: number;
  children?: ReactNode;
  className?: string;
}

interface StateDefaults {
  title: string;
  description: string;
  icon: OakIconName;
  badgeTone: StatusTone;
  badgeLabel: string;
  borderClass: string;
}

function getStateDefaults(kind: StateShellKind): StateDefaults {
  switch (kind) {
    case "loading":
      return {
        title: "Cargando contenido",
        description: "Estamos preparando la información actualizada.",
        icon: "state-loading",
        badgeTone: "info",
        badgeLabel: "Cargando datos",
        borderClass: "border-[var(--oak-border-control-default)]",
      };
    case "delayed":
      return {
        title: "La consulta está tardando más de lo habitual",
        description:
          "Seguimos consultando la disponibilidad actualizada. Puedes esperar unos segundos o volver al catálogo.",
        icon: "status-info",
        badgeTone: "info",
        badgeLabel: "Espera prolongada",
        borderClass: "border-[var(--oak-border-control-strong)]",
      };
    case "empty":
      return {
        title: "Tu primer reto empieza aquí",
        description:
          "Explora pruebas de trail y running en la Comunidad de Madrid y guarda tus favoritas para decidir con calma.",
        icon: "nav-challenges",
        badgeTone: "info",
        badgeLabel: "Sin elementos todavía",
        borderClass: "border-[var(--oak-border-control-default)]",
      };
    case "filtered-empty":
      return {
        title: "No hay pruebas abiertas con los filtros seleccionados",
        description:
          "Retira alguno de los filtros activos o amplía el municipio para descubrir otras pruebas abiertas.",
        icon: "action-filter",
        badgeTone: "warning",
        badgeLabel: "0 coincidencias",
        borderClass: "border-[var(--oak-border-control-default)]",
      };
    case "error":
      return {
        title: "No hemos podido cargar este bloque en este momento",
        description: "Tus datos siguen guardados. Puedes reintentar la operación de forma segura.",
        icon: "status-danger",
        badgeTone: "danger",
        badgeLabel: "Error recuperable",
        borderClass: "border-[var(--oak-status-danger-border-on-light)]",
      };
    case "offline":
      return {
        title: "Sin conexión a internet",
        description:
          "Comprueba tu red para comprobar plazas o continuar al pago. Los datos introducidos en el formulario se conservan.",
        icon: "state-offline",
        badgeTone: "warning",
        badgeLabel: "Modo sin conexión",
        borderClass: "border-[var(--oak-status-warning-border-on-light)]",
      };
    case "403":
      return {
        title: "No tienes permiso para acceder a esta sección",
        description:
          "Tu rol o membresía actual no permite consultar ni modificar este recurso. No se han expuesto datos de otras organizaciones.",
        icon: "status-disabled",
        badgeTone: "danger",
        badgeLabel: "Error 403 · Acceso restringido",
        borderClass: "border-[var(--oak-status-danger-border-on-light)]",
      };
    case "404":
      return {
        title: "No hemos encontrado esa página",
        description:
          "La ruta o prueba solicitada no existe o no está publicada para consulta pública.",
        icon: "status-warning",
        badgeTone: "warning",
        badgeLabel: "Error 404 · Recurso no disponible",
        borderClass: "border-[var(--oak-status-warning-border-on-light)]",
      };
  }
}

/**
 * Content state shell (F-15) enforcing exact single <h1> when asPageShell=true (fixes P1-007 P2-02 / SPEC-05).
 */
export function StateShell({
  kind,
  asPageShell = true,
  title,
  description,
  onRetry,
  onClearFilters,
  primaryHref,
  primaryLabel,
  secondaryHref,
  secondaryLabel,
  skeletonVariant = "card",
  skeletonCount = 2,
  children,
  className,
}: StateShellProps) {
  const defaults = getStateDefaults(kind);
  const resolvedTitle = title ?? defaults.title;
  const resolvedDescription = description ?? defaults.description;

  const headingClass = asPageShell
    ? "oak-font-display m-0 text-[clamp(30px,4vw,40px)] leading-[1.1] font-bold text-[var(--oak-text-brand)]"
    : "oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]";

  return (
    <section
      aria-live={kind === "error" || kind === "offline" ? "assertive" : "polite"}
      role={kind === "error" ? "alert" : undefined}
      className={[
        "flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]",
        defaults.borderClass,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <OakIcon name={defaults.icon} size={24} className="text-[var(--oak-text-brand)]" />
        <StatusBadge tone={defaults.badgeTone} label={defaults.badgeLabel} />
      </div>

      {asPageShell ? (
        <h1 className={headingClass}>{resolvedTitle}</h1>
      ) : (
        <h2 className={headingClass}>{resolvedTitle}</h2>
      )}

      <p className="m-0 max-w-2xl text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
        {resolvedDescription}
      </p>

      {kind === "loading" ? (
        <SkeletonBlock
          variant={skeletonVariant}
          count={skeletonCount}
          label="Cargando pruebas y datos..."
        />
      ) : null}

      {children}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {onRetry ? (
          <Button variant="primary" leadingIcon="action-retry" onClick={onRetry}>
            {kind === "offline" ? "Reintentar conexión" : "Reintentar"}
          </Button>
        ) : null}
        {onClearFilters ? (
          <Button variant="primary" leadingIcon="action-close" onClick={onClearFilters}>
            Limpiar filtros
          </Button>
        ) : null}
        {primaryHref && primaryLabel ? (
          <OakLink
            href={primaryHref}
            variant="nav"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
          >
            {primaryLabel}
          </OakLink>
        ) : kind === "empty" ? (
          <OakLink
            href="/explorar"
            variant="nav"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
          >
            Explorar retos en Madrid
          </OakLink>
        ) : kind === "403" ? (
          <OakLink
            href="/mis-retos"
            variant="nav"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
          >
            Ir a Mis retos
          </OakLink>
        ) : kind === "404" ? (
          <OakLink
            href="/explorar"
            variant="nav"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
          >
            Explorar retos
          </OakLink>
        ) : null}
        {secondaryHref && secondaryLabel ? (
          <OakLink href={secondaryHref} variant="return">
            {secondaryLabel}
          </OakLink>
        ) : kind === "403" || kind === "404" || kind === "delayed" ? (
          <OakLink href={kind === "delayed" ? "/explorar" : "/"} variant="return">
            {kind === "delayed" ? "Volver a Explorar" : "Ir al inicio"}
          </OakLink>
        ) : null}
      </div>
    </section>
  );
}
