import {
  isValidUuid,
  madridDateTimeLocalToUtcIso,
  normalizeMadridMunicipality,
  parseEurToCents,
  parseStrictPositiveIntClient,
  PG_INT32_MAX,
  utcIsoToMadridDateTimeLocal,
  type ProDiscipline,
  type ProEventEditorDataClient,
  type ProEventLevel,
} from "./pro-events-format";

export * from "./pro-events-format";

export interface ProPriceTierDraftValues {
  readonly key: string;
  readonly label: string;
  readonly amountEur: string;
  readonly managementFeeEur: string;
  readonly validFromLocal: string;
  readonly validUntilLocal: string;
  readonly maxQuantity: string;
}

export interface ProModalityDraftValues {
  readonly key: string;
  readonly name: string;
  readonly distanceMeters: string;
  readonly elevationGainMeters: string;
  readonly level: ProEventLevel;
  readonly timeLimitMinutes: string;
  readonly capacityLimit: string;
  readonly priceTiers: readonly ProPriceTierDraftValues[];
}

export interface ProCreateEventFormValues {
  readonly organizationId: string;
  readonly title: string;
  readonly slug: string;
  readonly discipline: ProDiscipline;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtLocal: string;
  readonly registrationClosesAtLocal: string;
  readonly regulationSummary: string;
  readonly cancellationPolicySummary: string;
  readonly publicContactEmail: string;
  readonly internalNotes: string;
  readonly privateOpsContactEmail: string;
  readonly privateOpsPhone: string;
  readonly commercialNotes: string;
  readonly modalities: readonly ProModalityDraftValues[];
}

export interface ProEditEventFormValues {
  readonly title: string;
  readonly discipline: ProDiscipline;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtLocal: string;
  readonly registrationClosesAtLocal: string;
  readonly regulationSummary: string;
  readonly cancellationPolicySummary: string;
  readonly publicContactEmail: string;
  readonly internalNotes: string;
  readonly privateOpsContactEmail: string;
  readonly privateOpsPhone: string;
  readonly commercialNotes: string;
}

export interface ProFormValidationIssue {
  readonly fieldId: string;
  readonly label: string;
  readonly message: string;
}

const KEBAB_SLUG_PATTERN = /^[a-z0-9-]+$/;
const EMAIL_BASIC_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidKebabSlugClient(value: string): boolean {
  return (
    value.length >= 3 &&
    value.length <= 100 &&
    KEBAB_SLUG_PATTERN.test(value) &&
    !value.startsWith("-") &&
    !value.endsWith("-") &&
    !value.includes("--")
  );
}

function hasSingleLineControlOrHtmlCharsClient(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

function hasDisallowedMultilineControlCharsClient(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const allowed = code === 0x09 || code === 0x0a || code === 0x0d;
    if (!allowed && (code <= 0x1f || code === 0x7f)) {
      return true;
    }
  }
  return false;
}

export function createDefaultPriceTierDraft(key: string): ProPriceTierDraftValues {
  return {
    key,
    label: "General",
    amountEur: "20,00",
    managementFeeEur: "1,50",
    validFromLocal: "",
    validUntilLocal: "",
    maxQuantity: "100",
  };
}

export function createDefaultModalityDraft(key: string, tierKey: string): ProModalityDraftValues {
  return {
    key,
    name: "",
    distanceMeters: "10000",
    elevationGainMeters: "250",
    level: "MEDIO",
    timeLimitMinutes: "120",
    capacityLimit: "100",
    priceTiers: [createDefaultPriceTierDraft(tierKey)],
  };
}

export function getInitialEditFormValues(detail: ProEventEditorDataClient): ProEditEventFormValues {
  return {
    title: detail.title,
    discipline: detail.discipline,
    municipality: normalizeMadridMunicipality(detail.municipality) ?? "",
    locationName: detail.locationName,
    startsAtLocal: utcIsoToMadridDateTimeLocal(detail.startsAtUtc),
    registrationClosesAtLocal: utcIsoToMadridDateTimeLocal(detail.registrationClosesAtUtc),
    regulationSummary: detail.regulationSummary ?? "",
    cancellationPolicySummary: detail.cancellationPolicySummary ?? "",
    publicContactEmail: detail.publicContactEmail ?? "",
    internalNotes: detail.privateOps.internalNotes ?? "",
    privateOpsContactEmail: detail.privateOps.privateOpsContactEmail ?? "",
    privateOpsPhone: detail.privateOps.privateOpsPhone ?? "",
    commercialNotes: detail.privateOps.commercialNotes ?? "",
  };
}

function validateCommonEventFields(
  values: ProEditEventFormValues,
  options: { readonly publicEmailOptional: boolean; readonly skipPublicFields?: boolean },
  issues: ProFormValidationIssue[],
): void {
  if (!options.skipPublicFields) {
    const title = values.title.trim();
    if (title.length < 3 || title.length > 160 || hasSingleLineControlOrHtmlCharsClient(title)) {
      issues.push({
        fieldId: "pro-event-title",
        label: "Título del evento",
        message: "Introduce un título válido de entre 3 y 160 caracteres.",
      });
    }

    if (values.discipline !== "trail" && values.discipline !== "running") {
      issues.push({
        fieldId: "pro-event-discipline",
        label: "Disciplina",
        message: "Selecciona trail o running.",
      });
    }

    if (normalizeMadridMunicipality(values.municipality) === null) {
      issues.push({
        fieldId: "pro-event-municipality",
        label: "Municipio",
        message: "Selecciona un municipio válido de la Comunidad de Madrid.",
      });
    }

    const locationName = values.locationName.trim();
    if (
      locationName.length < 2 ||
      locationName.length > 160 ||
      hasSingleLineControlOrHtmlCharsClient(locationName)
    ) {
      issues.push({
        fieldId: "pro-event-location",
        label: "Punto de salida o ubicación",
        message: "Indica una ubicación válida de entre 2 y 160 caracteres.",
      });
    }

    const startsUtc = madridDateTimeLocalToUtcIso(values.startsAtLocal);
    if (startsUtc === null) {
      issues.push({
        fieldId: "pro-event-starts-at",
        label: "Fecha y hora de inicio (Europe/Madrid)",
        message: "Introduce una fecha y hora local válida (Europe/Madrid).",
      });
    }

    const closesUtc = madridDateTimeLocalToUtcIso(values.registrationClosesAtLocal);
    if (closesUtc === null) {
      issues.push({
        fieldId: "pro-event-closes-at",
        label: "Cierre de inscripciones (Europe/Madrid)",
        message: "Introduce una fecha y hora de cierre válida (Europe/Madrid).",
      });
    }

    if (startsUtc !== null && closesUtc !== null && Date.parse(closesUtc) > Date.parse(startsUtc)) {
      issues.push({
        fieldId: "pro-event-closes-at",
        label: "Cierre de inscripciones (Europe/Madrid)",
        message: "El cierre de inscripciones debe ser anterior o igual al inicio del evento.",
      });
    }

    if (
      values.regulationSummary.length > 4000 ||
      hasDisallowedMultilineControlCharsClient(values.regulationSummary)
    ) {
      issues.push({
        fieldId: "pro-event-regulation",
        label: "Resumen del reglamento",
        message: "El reglamento admite hasta 4000 caracteres sin caracteres de control.",
      });
    }

    if (
      values.cancellationPolicySummary.length > 2000 ||
      hasDisallowedMultilineControlCharsClient(values.cancellationPolicySummary)
    ) {
      issues.push({
        fieldId: "pro-event-cancellation",
        label: "Política de cancelación",
        message: "La política admite hasta 2000 caracteres sin caracteres de control.",
      });
    }

    const publicEmail = values.publicContactEmail.trim();
    if (publicEmail.length > 0) {
      if (publicEmail.length > 254 || !EMAIL_BASIC_PATTERN.test(publicEmail)) {
        issues.push({
          fieldId: "pro-event-public-email",
          label: "Correo de contacto público",
          message: "Introduce un correo electrónico con formato válido.",
        });
      }
    } else if (!options.publicEmailOptional) {
      issues.push({
        fieldId: "pro-event-public-email",
        label: "Correo de contacto público",
        message: "Indica un correo electrónico de contacto público válido.",
      });
    }
  }

  if (
    values.internalNotes.length > 2000 ||
    hasDisallowedMultilineControlCharsClient(values.internalNotes)
  ) {
    issues.push({
      fieldId: "pro-event-internal-notes",
      label: "Notas internas privadas",
      message: "Las notas internas admiten hasta 2000 caracteres sin caracteres de control.",
    });
  }

  const opsEmail = values.privateOpsContactEmail.trim();
  if (opsEmail.length > 0 && (opsEmail.length > 254 || !EMAIL_BASIC_PATTERN.test(opsEmail))) {
    issues.push({
      fieldId: "pro-event-ops-email",
      label: "Correo interno de operativa",
      message: "Introduce un correo interno con formato válido o déjalo vacío.",
    });
  }

  const opsPhone = values.privateOpsPhone.trim();
  if (
    opsPhone.length > 0 &&
    (opsPhone.length > 30 || hasSingleLineControlOrHtmlCharsClient(opsPhone))
  ) {
    issues.push({
      fieldId: "pro-event-ops-phone",
      label: "Teléfono interno de operativa",
      message: "El teléfono interno admite hasta 30 caracteres válidos.",
    });
  }

  if (
    values.commercialNotes.length > 2000 ||
    hasDisallowedMultilineControlCharsClient(values.commercialNotes)
  ) {
    issues.push({
      fieldId: "pro-event-commercial-notes",
      label: "Notas comerciales privadas",
      message: "Las notas comerciales admiten hasta 2000 caracteres sin caracteres de control.",
    });
  }
}

export function validateCreateEventDraftClient(
  values: ProCreateEventFormValues,
): ProFormValidationIssue[] {
  const issues: ProFormValidationIssue[] = [];

  if (!isValidUuid(values.organizationId)) {
    issues.push({
      fieldId: "pro-event-org",
      label: "Organización",
      message: "Selecciona una organización activa válida.",
    });
  }

  validateCommonEventFields(values, { publicEmailOptional: true }, issues);

  const slug = values.slug.trim();
  if (!isValidKebabSlugClient(slug)) {
    issues.push({
      fieldId: "pro-event-slug",
      label: "Identificador web (slug)",
      message: "Usa entre 3 y 100 caracteres en minúsculas, números y guiones simples.",
    });
  }

  if (values.modalities.length === 0) {
    issues.push({
      fieldId: "pro-modalities-section",
      label: "Modalidades",
      message: "Añade al menos una modalidad con una tarifa en EUR.",
    });
    return issues;
  }

  const seenModNames = new Set<string>();
  values.modalities.forEach((mod, modIdx) => {
    const modNum = modIdx + 1;
    const modPrefix = `pro-mod-${String(modIdx)}`;
    const modName = mod.name.trim();
    if (
      modName.length < 2 ||
      modName.length > 120 ||
      hasSingleLineControlOrHtmlCharsClient(modName)
    ) {
      issues.push({
        fieldId: `${modPrefix}-name`,
        label: `Modalidad ${String(modNum)} · Nombre`,
        message: "Introduce un nombre válido de entre 2 y 120 caracteres.",
      });
    } else if (seenModNames.has(modName)) {
      issues.push({
        fieldId: `${modPrefix}-name`,
        label: `Modalidad ${String(modNum)} · Nombre`,
        message: "El nombre de cada modalidad debe ser único dentro del evento.",
      });
    }
    seenModNames.add(modName);

    if (parseStrictPositiveIntClient(mod.distanceMeters, 1) === null) {
      issues.push({
        fieldId: `${modPrefix}-distance`,
        label: `Modalidad ${String(modNum)} · Distancia (m)`,
        message: "Introduce una distancia entera en metros mayor que 0.",
      });
    }

    if (parseStrictPositiveIntClient(mod.elevationGainMeters, 0) === null) {
      issues.push({
        fieldId: `${modPrefix}-elevation`,
        label: `Modalidad ${String(modNum)} · Desnivel positivo (m)`,
        message: "Introduce un desnivel entero igual o mayor que 0.",
      });
    }

    if (parseStrictPositiveIntClient(mod.timeLimitMinutes, 1) === null) {
      issues.push({
        fieldId: `${modPrefix}-time-limit`,
        label: `Modalidad ${String(modNum)} · Tiempo límite (min)`,
        message: "Introduce un tiempo límite entero mayor que 0.",
      });
    }

    const capacity = parseStrictPositiveIntClient(mod.capacityLimit, 1);
    if (capacity === null) {
      issues.push({
        fieldId: `${modPrefix}-capacity`,
        label: `Modalidad ${String(modNum)} · Cupo máximo`,
        message: "Introduce un cupo entero mayor que 0.",
      });
    }

    if (mod.priceTiers.length === 0) {
      issues.push({
        fieldId: `${modPrefix}-name`,
        label: `Modalidad ${String(modNum)} · Tarifas`,
        message: "Añade al menos un tramo de tarifa en EUR.",
      });
      return;
    }

    const seenTierLabels = new Set<string>();
    mod.priceTiers.forEach((tier, tierIdx) => {
      const tierNum = tierIdx + 1;
      const tierPrefix = `${modPrefix}-tier-${String(tierIdx)}`;
      const tierLabel = tier.label.trim();
      if (
        tierLabel.length < 1 ||
        tierLabel.length > 80 ||
        hasSingleLineControlOrHtmlCharsClient(tierLabel)
      ) {
        issues.push({
          fieldId: `${tierPrefix}-label`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Etiqueta`,
          message: "Introduce una etiqueta válida de entre 1 y 80 caracteres.",
        });
      } else if (seenTierLabels.has(tierLabel)) {
        issues.push({
          fieldId: `${tierPrefix}-label`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Etiqueta`,
          message: "Cada tramo de una misma modalidad debe tener una etiqueta única.",
        });
      }
      seenTierLabels.add(tierLabel);

      const amountCents = parseEurToCents(tier.amountEur);
      if (amountCents === null) {
        issues.push({
          fieldId: `${tierPrefix}-amount`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Importe base (EUR)`,
          message: "Introduce un importe en euros válido con hasta 2 decimales (ej. 22,50).",
        });
      }

      const feeCents = parseEurToCents(tier.managementFeeEur);
      if (feeCents === null) {
        issues.push({
          fieldId: `${tierPrefix}-fee`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Gestión (EUR)`,
          message: "Introduce gastos de gestión válidos con hasta 2 decimales (ej. 1,50).",
        });
      } else if (amountCents !== null && amountCents + feeCents > PG_INT32_MAX) {
        issues.push({
          fieldId: `${tierPrefix}-fee`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Gestión (EUR)`,
          message: "La suma del importe base y los gastos excede el rango admitido.",
        });
      }

      const validFromUtc = madridDateTimeLocalToUtcIso(tier.validFromLocal);
      if (validFromUtc === null) {
        issues.push({
          fieldId: `${tierPrefix}-from`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Inicio vigencia`,
          message: "Introduce una fecha y hora de inicio válida (Europe/Madrid).",
        });
      }

      const validUntilUtc = madridDateTimeLocalToUtcIso(tier.validUntilLocal);
      if (validUntilUtc === null) {
        issues.push({
          fieldId: `${tierPrefix}-until`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Fin vigencia`,
          message: "Introduce una fecha y hora de fin válida (Europe/Madrid).",
        });
      }

      if (
        validFromUtc !== null &&
        validUntilUtc !== null &&
        Date.parse(validFromUtc) > Date.parse(validUntilUtc)
      ) {
        issues.push({
          fieldId: `${tierPrefix}-until`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Fin vigencia`,
          message: "El fin de vigencia debe ser posterior o igual al inicio.",
        });
      }

      const maxQty = parseStrictPositiveIntClient(tier.maxQuantity, 1);
      if (maxQty === null) {
        issues.push({
          fieldId: `${tierPrefix}-max-qty`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Cupo tramo`,
          message: "Introduce un cupo entero mayor que 0.",
        });
      } else if (capacity !== null && maxQty > capacity) {
        issues.push({
          fieldId: `${tierPrefix}-max-qty`,
          label: `Modalidad ${String(modNum)} · Tarifa ${String(tierNum)} · Cupo tramo`,
          message: "El cupo del tramo no puede superar el cupo máximo de la modalidad.",
        });
      }
    });
  });

  return issues;
}

export function validateUpdateEventDraftClient(
  values: ProEditEventFormValues,
  isTerminal: boolean,
  hasExistingPublicEmail: boolean,
): ProFormValidationIssue[] {
  const issues: ProFormValidationIssue[] = [];
  validateCommonEventFields(
    values,
    {
      publicEmailOptional: !hasExistingPublicEmail,
      skipPublicFields: isTerminal,
    },
    issues,
  );
  return issues;
}
