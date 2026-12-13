"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import { OakIcon } from "@/components/icons/OakIcons";
import { Button, IconButton } from "@/components/ui/Button";
import { SelectField, type SelectOption } from "@/components/ui/FormFields";

export interface SearchSubmitPayload {
  query: string;
  discipline: string;
  municipality: string;
}

export interface SearchInputProps {
  initialQuery?: string;
  initialDiscipline?: string;
  initialMunicipality?: string;
  disciplineOptions?: readonly SelectOption[];
  municipalityOptions?: readonly SelectOption[];
  onSearch: (payload: SearchSubmitPayload) => void;
  onClear?: () => void;
  loading?: boolean;
  disabled?: boolean;
  error?: string;
  resultsAnnouncement?: string;
  formAriaLabel?: string;
  className?: string;
}

/**
 * Deterministic search bar (F-04) without AI recommendations, PII capture or map toggle (D0).
 */
export function SearchInput({
  initialQuery = "",
  initialDiscipline = "",
  initialMunicipality = "",
  disciplineOptions,
  municipalityOptions,
  onSearch,
  onClear,
  loading = false,
  disabled = false,
  error,
  resultsAnnouncement,
  formAriaLabel = "Buscar retos deportivos en la Comunidad de Madrid",
  className,
}: SearchInputProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const [query, setQuery] = useState(initialQuery);
  const [discipline, setDiscipline] = useState(initialDiscipline);
  const [municipality, setMunicipality] = useState(initialMunicipality);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled || loading) {
      return;
    }
    onSearch({
      query: query.trim().slice(0, 80),
      discipline,
      municipality,
    });
  };

  const handleClear = () => {
    setQuery("");
    setDiscipline("");
    setMunicipality("");
    onClear?.();
  };

  const hasValues = query.length > 0 || discipline.length > 0 || municipality.length > 0;

  return (
    <form
      role="search"
      aria-label={formAriaLabel}
      onSubmit={handleSubmit}
      className={[
        "flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 shadow-[var(--oak-elevation-sm)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
        <div className="flex flex-col gap-1.5 md:col-span-5">
          <label
            htmlFor={inputId}
            className="text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]"
          >
            Nombre del reto o zona
          </label>
          <div className="relative flex items-center gap-2">
            <span className="pointer-events-none absolute left-3.5 text-[var(--oak-text-secondary)]">
              <OakIcon name="nav-search" size={20} />
            </span>
            <input
              id={inputId}
              type="search"
              maxLength={80}
              disabled={disabled}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              placeholder="Ej. Lozoya, Cercedilla o trail"
              className={[
                "min-h-[48px] w-full rounded-[var(--oak-radius-md)] py-2.5 pr-3.5 pl-10 text-[16px] leading-[1.5]",
                disabled
                  ? "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)]"
                  : error
                    ? "border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-text-primary)]"
                    : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)] focus:border-[var(--oak-border-control-strong)]",
              ].join(" ")}
            />
          </div>
        </div>

        {disciplineOptions ? (
          <div className="md:col-span-2">
            <SelectField
              label="Disciplina"
              value={discipline}
              onChange={(event) => setDiscipline(event.target.value)}
              disabled={disabled}
              placeholderOption="Todas"
              options={disciplineOptions}
            />
          </div>
        ) : null}

        {municipalityOptions ? (
          <div className="md:col-span-3">
            <SelectField
              label="Municipio en Madrid"
              value={municipality}
              onChange={(event) => setMunicipality(event.target.value)}
              disabled={disabled}
              placeholderOption="Todos"
              options={municipalityOptions}
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 md:col-span-2 md:justify-end">
          {hasValues ? (
            <IconButton
              icon="action-close"
              aria-label="Limpiar búsqueda"
              disabled={disabled || loading}
              onClick={handleClear}
            />
          ) : null}
          <Button
            type="submit"
            variant="primary"
            leadingIcon="nav-search"
            loading={loading}
            loadingLabel="Buscando..."
            disabled={disabled}
          >
            Buscar retos
          </Button>
        </div>
      </div>

      {error ? (
        <p
          id={errorId}
          role="alert"
          className="m-0 inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--oak-status-danger-fg-on-light)]"
        >
          <OakIcon name="status-danger" size={16} />
          <span>{error}</span>
        </p>
      ) : null}

      {resultsAnnouncement ? (
        <p
          aria-live="polite"
          role="status"
          className="m-0 text-[14px] text-[var(--oak-text-secondary)]"
        >
          {resultsAnnouncement}
        </p>
      ) : null}
    </form>
  );
}
