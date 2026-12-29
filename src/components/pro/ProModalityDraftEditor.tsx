"use client";

import { Button, SelectField, TextField } from "@/components/ui";
import {
  createDefaultPriceTierDraft,
  type ProModalityDraftValues,
  type ProPriceTierDraftValues,
} from "./pro-events-client";
import {
  formatEurCents,
  parseEurToCents,
  PRO_LEVEL_OPTIONS,
  type ProEventLevel,
} from "./pro-events-format";

export interface ProModalityDraftEditorProps {
  readonly modality: ProModalityDraftValues;
  readonly modalityIndex: number;
  readonly canRemoveModality: boolean;
  readonly isSaving: boolean;
  readonly fieldErrorMap: ReadonlyMap<string, string>;
  readonly allocateKey: (prefix: string) => string;
  readonly onUpdateModality: (
    updater: (mod: ProModalityDraftValues) => ProModalityDraftValues,
  ) => void;
  readonly onRemoveModality: () => void;
  readonly onClearFieldIssue: (fieldId: string) => void;
}

/**
 * Editable modality and EUR price-tier fieldset for /pro/eventos/nuevo draft creation.
 */
export function ProModalityDraftEditor({
  modality,
  modalityIndex,
  canRemoveModality,
  isSaving,
  fieldErrorMap,
  allocateKey,
  onUpdateModality,
  onRemoveModality,
  onClearFieldIssue,
}: ProModalityDraftEditorProps) {
  const modPrefix = `pro-mod-${String(modalityIndex)}`;

  const updateTier = (
    tierIdx: number,
    updater: (tier: ProPriceTierDraftValues) => ProPriceTierDraftValues,
  ) => {
    onUpdateModality((cur) => ({
      ...cur,
      priceTiers: cur.priceTiers.map((tier, idx) => (idx === tierIdx ? updater(tier) : tier)),
    }));
  };

  return (
    <fieldset className="m-0 flex flex-col gap-4 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4">
      <legend className="px-2 text-[16px] font-semibold text-[var(--oak-text-brand)]">
        Modalidad {String(modalityIndex + 1)}
      </legend>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <TextField
          id={`${modPrefix}-name`}
          label="Nombre de la modalidad"
          required
          maxLength={120}
          readOnly={isSaving}
          value={modality.name}
          error={fieldErrorMap.get(`${modPrefix}-name`)}
          onChange={(event) => {
            onUpdateModality((cur) => ({ ...cur, name: event.target.value }));
            onClearFieldIssue(`${modPrefix}-name`);
          }}
          className="md:col-span-2 lg:col-span-2"
        />

        <SelectField
          id={`${modPrefix}-level`}
          label="Nivel orientativo"
          required
          disabled={isSaving}
          options={PRO_LEVEL_OPTIONS}
          value={modality.level}
          onChange={(event) => {
            onUpdateModality((cur) => ({
              ...cur,
              level: event.target.value as ProEventLevel,
            }));
          }}
        />

        <TextField
          id={`${modPrefix}-distance`}
          inputMode="numeric"
          label="Distancia (metros)"
          required
          readOnly={isSaving}
          value={modality.distanceMeters}
          error={fieldErrorMap.get(`${modPrefix}-distance`)}
          onChange={(event) => {
            onUpdateModality((cur) => ({ ...cur, distanceMeters: event.target.value }));
            onClearFieldIssue(`${modPrefix}-distance`);
          }}
        />

        <TextField
          id={`${modPrefix}-elevation`}
          inputMode="numeric"
          label="Desnivel positivo (metros)"
          required
          readOnly={isSaving}
          value={modality.elevationGainMeters}
          error={fieldErrorMap.get(`${modPrefix}-elevation`)}
          onChange={(event) => {
            onUpdateModality((cur) => ({ ...cur, elevationGainMeters: event.target.value }));
            onClearFieldIssue(`${modPrefix}-elevation`);
          }}
        />

        <TextField
          id={`${modPrefix}-time-limit`}
          inputMode="numeric"
          label="Tiempo límite (minutos)"
          required
          readOnly={isSaving}
          value={modality.timeLimitMinutes}
          error={fieldErrorMap.get(`${modPrefix}-time-limit`)}
          onChange={(event) => {
            onUpdateModality((cur) => ({ ...cur, timeLimitMinutes: event.target.value }));
            onClearFieldIssue(`${modPrefix}-time-limit`);
          }}
        />

        <TextField
          id={`${modPrefix}-capacity`}
          inputMode="numeric"
          label="Cupo máximo de plazas"
          required
          readOnly={isSaving}
          value={modality.capacityLimit}
          error={fieldErrorMap.get(`${modPrefix}-capacity`)}
          onChange={(event) => {
            onUpdateModality((cur) => ({ ...cur, capacityLimit: event.target.value }));
            onClearFieldIssue(`${modPrefix}-capacity`);
          }}
        />
      </div>

      <div className="flex flex-col gap-3 border-t border-[var(--oak-border-divider-decorative)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="m-0 text-[15px] font-semibold text-[var(--oak-text-brand)]">
            Tramos de precio EUR ({String(modality.priceTiers.length)})
          </h3>
          <Button
            variant="secondary"
            disabled={isSaving}
            onClick={() => {
              onUpdateModality((cur) => ({
                ...cur,
                priceTiers: [...cur.priceTiers, createDefaultPriceTierDraft(allocateKey("tier"))],
              }));
            }}
          >
            Añadir tramo EUR
          </Button>
        </div>

        {modality.priceTiers.map((tier, tierIdx) => {
          const tierPrefix = `${modPrefix}-tier-${String(tierIdx)}`;
          const amountCents = parseEurToCents(tier.amountEur);
          const feeCents = parseEurToCents(tier.managementFeeEur);
          const totalPreview =
            amountCents !== null && feeCents !== null
              ? formatEurCents(amountCents + feeCents)
              : "Importe pendiente";
          return (
            <div
              key={tier.key}
              className="flex flex-col gap-3 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="m-0 text-[14px] font-semibold text-[var(--oak-text-brand)]">
                  Tramo {String(tierIdx + 1)} · Total calculado: {totalPreview}
                </p>
                {modality.priceTiers.length > 1 ? (
                  <Button
                    variant="tertiary"
                    disabled={isSaving}
                    onClick={() => {
                      onUpdateModality((cur) => ({
                        ...cur,
                        priceTiers: cur.priceTiers.filter((_, idx) => idx !== tierIdx),
                      }));
                    }}
                  >
                    Quitar tramo {String(tierIdx + 1)}
                  </Button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                <TextField
                  id={`${tierPrefix}-label`}
                  label="Etiqueta del tramo"
                  required
                  maxLength={80}
                  readOnly={isSaving}
                  value={tier.label}
                  error={fieldErrorMap.get(`${tierPrefix}-label`)}
                  onChange={(event) => {
                    updateTier(tierIdx, (cur) => ({ ...cur, label: event.target.value }));
                    onClearFieldIssue(`${tierPrefix}-label`);
                  }}
                />

                <TextField
                  id={`${tierPrefix}-amount`}
                  inputMode="decimal"
                  label="Importe base (EUR)"
                  required
                  readOnly={isSaving}
                  hint="Ej.: 22,50 o 22.50"
                  value={tier.amountEur}
                  error={fieldErrorMap.get(`${tierPrefix}-amount`)}
                  onChange={(event) => {
                    updateTier(tierIdx, (cur) => ({ ...cur, amountEur: event.target.value }));
                    onClearFieldIssue(`${tierPrefix}-amount`);
                  }}
                />

                <TextField
                  id={`${tierPrefix}-fee`}
                  inputMode="decimal"
                  label="Gastos de gestión (EUR)"
                  required
                  readOnly={isSaving}
                  hint="Ej.: 1,50 o 0"
                  value={tier.managementFeeEur}
                  error={fieldErrorMap.get(`${tierPrefix}-fee`)}
                  onChange={(event) => {
                    updateTier(tierIdx, (cur) => ({
                      ...cur,
                      managementFeeEur: event.target.value,
                    }));
                    onClearFieldIssue(`${tierPrefix}-fee`);
                  }}
                />

                <TextField
                  id={`${tierPrefix}-from`}
                  type="datetime-local"
                  label="Inicio vigencia (Europe/Madrid)"
                  required
                  readOnly={isSaving}
                  value={tier.validFromLocal}
                  error={fieldErrorMap.get(`${tierPrefix}-from`)}
                  onChange={(event) => {
                    updateTier(tierIdx, (cur) => ({ ...cur, validFromLocal: event.target.value }));
                    onClearFieldIssue(`${tierPrefix}-from`);
                  }}
                />

                <TextField
                  id={`${tierPrefix}-until`}
                  type="datetime-local"
                  label="Fin vigencia (Europe/Madrid)"
                  required
                  readOnly={isSaving}
                  value={tier.validUntilLocal}
                  error={fieldErrorMap.get(`${tierPrefix}-until`)}
                  onChange={(event) => {
                    updateTier(tierIdx, (cur) => ({ ...cur, validUntilLocal: event.target.value }));
                    onClearFieldIssue(`${tierPrefix}-until`);
                  }}
                />

                <TextField
                  id={`${tierPrefix}-max-qty`}
                  inputMode="numeric"
                  label="Cupo máximo del tramo"
                  required
                  readOnly={isSaving}
                  value={tier.maxQuantity}
                  error={fieldErrorMap.get(`${tierPrefix}-max-qty`)}
                  onChange={(event) => {
                    updateTier(tierIdx, (cur) => ({ ...cur, maxQuantity: event.target.value }));
                    onClearFieldIssue(`${tierPrefix}-max-qty`);
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {canRemoveModality ? (
        <div className="flex justify-end">
          <Button variant="tertiary" disabled={isSaving} onClick={onRemoveModality}>
            Quitar modalidad {String(modalityIndex + 1)}
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}
