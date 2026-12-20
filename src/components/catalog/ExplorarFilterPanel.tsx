"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/Button";
import { DialogSheet } from "@/components/ui/DialogSheet";
import { DateField, SelectField, TextField } from "@/components/ui/FormFields";
import { OakLink } from "@/components/ui/OakLink";
import { DEFAULT_CATALOG_SORT_ORDER } from "@/modules/catalog/domain/catalog";
import {
  EXPLORAR_DISCIPLINE_OPTIONS,
  EXPLORAR_DISTANCE_BUCKET_OPTIONS,
  EXPLORAR_LEVEL_OPTIONS,
  EXPLORAR_MUNICIPALITY_OPTIONS,
  EXPLORAR_SORT_OPTIONS,
  type ExplorarFiltersState,
} from "./catalog-format";

export interface ExplorarFilterPanelProps {
  readonly filters: ExplorarFiltersState;
  readonly activeFilterCount: number;
  readonly canonicalQueryKey: string;
}

const SUBMITTED_FILTER_KEYS = [
  "q",
  "disciplina",
  "municipio",
  "fechaDesde",
  "fechaHasta",
  "distancia",
  "distMinKm",
  "distMaxKm",
  "nivel",
  "orden",
] as const;

function buildCleanExploreHrefFromFormData(formData: FormData): string {
  const params = new URLSearchParams();
  for (const key of SUBMITTED_FILTER_KEYS) {
    const entry = formData.get(key);
    if (typeof entry !== "string") {
      continue;
    }
    const trimmed = entry.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (key === "orden" && trimmed === DEFAULT_CATALOG_SORT_ORDER) {
      continue;
    }
    params.set(key, trimmed);
  }
  const qs = params.toString();
  return qs.length > 0 ? `/explorar?${qs}` : "/explorar";
}

interface FilterFormFieldsProps {
  readonly idPrefix: string;
  readonly filters: ExplorarFiltersState;
  readonly activeFilterCount: number;
  readonly formAriaLabel: string;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onClearNavigate?: () => void;
}

function FilterFormFields({
  idPrefix,
  filters,
  activeFilterCount,
  formAriaLabel,
  onSubmit,
  onClearNavigate,
}: FilterFormFieldsProps) {
  return (
    <form
      role="search"
      action="/explorar"
      method="get"
      aria-label={formAriaLabel}
      onSubmit={onSubmit}
      className="flex flex-col gap-4"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <div className="md:col-span-2 lg:col-span-2">
          <TextField
            id={`${idPrefix}-q`}
            name="q"
            type="search"
            label="Buscar por nombre, municipio o club"
            maxLength={80}
            autoComplete="off"
            placeholder="Ej. Cercedilla, Getafe o trail"
            defaultValue={filters.q ?? ""}
          />
        </div>

        <SelectField
          id={`${idPrefix}-disciplina`}
          name="disciplina"
          label="Disciplina"
          placeholderOption="Todas"
          options={EXPLORAR_DISCIPLINE_OPTIONS}
          defaultValue={filters.disciplina ?? ""}
        />

        <SelectField
          id={`${idPrefix}-municipio`}
          name="municipio"
          label="Municipio (Comunidad de Madrid)"
          placeholderOption="Todos los municipios"
          options={EXPLORAR_MUNICIPALITY_OPTIONS}
          defaultValue={filters.municipio ?? ""}
        />

        <DateField
          id={`${idPrefix}-fechaDesde`}
          name="fechaDesde"
          label="Fecha desde"
          defaultValue={filters.fechaDesde ?? ""}
        />

        <DateField
          id={`${idPrefix}-fechaHasta`}
          name="fechaHasta"
          label="Fecha hasta"
          defaultValue={filters.fechaHasta ?? ""}
        />

        <SelectField
          id={`${idPrefix}-distancia`}
          name="distancia"
          label="Rango de distancia"
          placeholderOption="Todas las distancias"
          options={EXPLORAR_DISTANCE_BUCKET_OPTIONS}
          defaultValue={filters.distancia ?? ""}
        />

        <SelectField
          id={`${idPrefix}-nivel`}
          name="nivel"
          label="Nivel"
          placeholderOption="Todos los niveles"
          options={EXPLORAR_LEVEL_OPTIONS}
          defaultValue={filters.nivel ?? ""}
        />

        <TextField
          id={`${idPrefix}-distMinKm`}
          name="distMinKm"
          type="number"
          label="Distancia mínima (km)"
          min={1}
          max={500}
          step={1}
          inputMode="numeric"
          placeholder="Ej. 10"
          defaultValue={filters.distMinKm !== null ? String(filters.distMinKm) : ""}
        />

        <TextField
          id={`${idPrefix}-distMaxKm`}
          name="distMaxKm"
          type="number"
          label="Distancia máxima (km)"
          min={1}
          max={500}
          step={1}
          inputMode="numeric"
          placeholder="Ej. 30"
          defaultValue={filters.distMaxKm !== null ? String(filters.distMaxKm) : ""}
        />

        <div className="md:col-span-2 lg:col-span-2">
          <SelectField
            id={`${idPrefix}-orden`}
            name="orden"
            label="Ordenar por"
            options={EXPLORAR_SORT_OPTIONS}
            defaultValue={filters.orden}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--oak-border-divider-decorative)] pt-4">
        <Button type="submit" variant="primary" leadingIcon="action-filter">
          Aplicar filtros
        </Button>
        <OakLink href="/explorar" variant="return" icon="action-close" onClick={onClearNavigate}>
          {activeFilterCount > 0
            ? `Limpiar filtros (${String(activeFilterCount)})`
            : "Limpiar filtros"}
        </OakLink>
      </div>
    </form>
  );
}

/**
 * Progressive-enhancement deterministic filter & sort panel with inline tablet/desktop layout and accessible mobile sheet.
 */
export function ExplorarFilterPanel({
  filters,
  activeFilterCount,
  canonicalQueryKey,
}: ExplorarFilterPanelProps) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSubmit = (closeMobileSheet: boolean) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const targetHref = buildCleanExploreHrefFromFormData(new FormData(event.currentTarget));
    if (closeMobileSheet) {
      setMobileOpen(false);
    }
    router.push(targetHref);
  };

  return (
    <section
      aria-labelledby="explorar-filtros-heading"
      className="flex flex-col gap-4 rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 text-[var(--oak-text-primary)] shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2
            id="explorar-filtros-heading"
            className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]"
          >
            Filtros y ordenación
          </h2>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
            Al aplicar filtros u orden se muestra siempre la primera página con resultados
            actualizados.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 md:hidden">
        <DialogSheet
          open={mobileOpen}
          onOpenChange={setMobileOpen}
          variant="sheet"
          title="Filtrar y ordenar retos"
          description="Combina criterios deterministas para encontrar pruebas abiertas en la Comunidad de Madrid."
          closeLabel="Cerrar filtros"
          trigger={
            <Button type="button" variant="primary" leadingIcon="action-filter">
              {activeFilterCount > 0
                ? `Abrir filtros (${String(activeFilterCount)})`
                : "Abrir filtros"}
            </Button>
          }
        >
          <FilterFormFields
            key={`mobile-${canonicalQueryKey}`}
            idPrefix="explorar-mobile"
            filters={filters}
            activeFilterCount={activeFilterCount}
            formAriaLabel="Filtrar y ordenar retos en móvil"
            onSubmit={handleSubmit(true)}
            onClearNavigate={() => setMobileOpen(false)}
          />
        </DialogSheet>

        {activeFilterCount > 0 ? (
          <OakLink href="/explorar" variant="return" icon="action-close">
            Limpiar filtros
          </OakLink>
        ) : null}
      </div>

      <div className="hidden md:block">
        <FilterFormFields
          key={`desktop-${canonicalQueryKey}`}
          idPrefix="explorar-desktop"
          filters={filters}
          activeFilterCount={activeFilterCount}
          formAriaLabel="Filtrar y ordenar retos en la Comunidad de Madrid"
          onSubmit={handleSubmit(false)}
        />
      </div>
    </section>
  );
}
