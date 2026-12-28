"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { OakIcon } from "@/components/icons/OakIcons";
import {
  Button,
  CheckboxField,
  FormErrorSummary,
  InlineAlert,
  StatusBadge,
  type FormErrorItem,
} from "@/components/ui";
import {
  D1_09_DEFAULT_MESSAGE_ES,
  D1_09_LOCK_STATUS,
  D1_09_MINOR_PROFILE_MESSAGE_ES,
  extractConsentClientItemFromResponse,
  extractConsentListFromResponse,
  formatConsentDateMadrid,
  formatConsentPurposeLabel,
  getLatestConsentForPurpose,
  isBrowserOffline,
  parseProfileApiError,
  PROFILE_CURRENT_CONSENT_POLICY_SUMMARY_ES,
  PROFILE_CURRENT_CONSENT_PURPOSE,
  PROFILE_CURRENT_CONSENT_VERSION,
  PROFILE_GDPR_PHASE_NOTICE_ES,
  PROFILE_NETWORK_ERROR_ES,
  PROFILE_SESSION_EXPIRED_HREF,
  readSafeJson,
  sortConsentHistoryDescending,
  type ConsentClientItem,
  type ProfileNotice,
} from "./profile-client";

export interface ProfilePrivacySectionProps {
  readonly initialConsents: readonly ConsentClientItem[];
  readonly initialConsentsLoadError?: boolean;
  readonly onLogout: () => void;
  readonly isLoggingOut?: boolean;
}

const CONSENT_CHECKBOX_ID = "profile-consent-event-comms";

/**
 * Append-only consent management, D1-09 locked data notice, future GDPR phase notice and logout.
 * Zero dead /privacidad links (AMB-P407-01) and zero identity/medical inputs.
 */
export function ProfilePrivacySection({
  initialConsents,
  initialConsentsLoadError = false,
  onLogout,
  isLoggingOut = false,
}: ProfilePrivacySectionProps) {
  const router = useRouter();
  const [consents, setConsents] = useState<ConsentClientItem[]>(() =>
    sortConsentHistoryDescending(initialConsents),
  );
  const [consentsLoadError, setConsentsLoadError] = useState(initialConsentsLoadError);
  const [isReloadingHistory, setIsReloadingHistory] = useState(false);

  // Never pre-check consent checkboxes (GDPR explicit affirmative action).
  const [policyConfirmed, setPolicyConfirmed] = useState(false);
  const [consentFieldError, setConsentFieldError] = useState<string | undefined>(undefined);
  const [submitAlert, setSubmitAlert] = useState<ProfileNotice | null>(null);
  const [isSubmittingConsent, setIsSubmittingConsent] = useState(false);
  const [submitErrorFocusCount, setSubmitErrorFocusCount] = useState(0);
  const [serverErrorAnnouncement, setServerErrorAnnouncement] = useState<string | undefined>(
    undefined,
  );

  const submittingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);

  const latestEventComms = getLatestConsentForPurpose(consents, PROFILE_CURRENT_CONSENT_PURPOSE);
  const isEventCommsActive = latestEventComms?.granted === true;

  const errorItems: FormErrorItem[] = consentFieldError
    ? [
        {
          fieldId: CONSENT_CHECKBOX_ID,
          label: "Confirmación de comunicaciones",
          message: consentFieldError,
        },
      ]
    : [];

  useEffect(() => {
    if (!shouldFocusSummaryRef.current || errorItems.length === 0) {
      return;
    }
    shouldFocusSummaryRef.current = false;
    summaryRef.current?.focus();
  }, [errorItems.length, submitErrorFocusCount]);

  const submitConsentDecision = async (granted: boolean) => {
    if (submittingRef.current) {
      return;
    }

    if (granted && !policyConfirmed) {
      setConsentFieldError(
        "Marca la casilla para confirmar que autorizas comunicaciones de eventos según la versión vigente.",
      );
      setSubmitAlert(null);
      setServerErrorAnnouncement(undefined);
      shouldFocusSummaryRef.current = true;
      setSubmitErrorFocusCount((prev) => prev + 1);
      return;
    }

    if (isBrowserOffline()) {
      setSubmitAlert({
        tone: "warning",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
      return;
    }

    submittingRef.current = true;
    setIsSubmittingConsent(true);
    setConsentFieldError(undefined);
    setSubmitAlert(null);
    setServerErrorAnnouncement(undefined);

    try {
      const response = await fetch("/api/v1/athlete/consents", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          purpose: PROFILE_CURRENT_CONSENT_PURPOSE,
          consentVersion: PROFILE_CURRENT_CONSENT_VERSION,
          granted,
        }),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsedError = parseProfileApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido registrar tu consentimiento",
        );

        if (parsedError.requiresLogin) {
          router.push(PROFILE_SESSION_EXPIRED_HREF);
          return;
        }

        const firstConsentError = parsedError.fieldErrors[0]?.message;
        if (firstConsentError && parsedError.status === 422) {
          setConsentFieldError(firstConsentError);
          setServerErrorAnnouncement(
            "Revisa la confirmación de consentimiento en el formulario (1 error).",
          );
          setSubmitAlert(null);
        } else {
          setSubmitAlert({
            tone: parsedError.status === 429 ? "warning" : "danger",
            title: parsedError.title,
            description: parsedError.description,
          });
        }
        return;
      }

      const created = extractConsentClientItemFromResponse(payload);
      if (created) {
        setConsents((prev) => sortConsentHistoryDescending([created, ...prev]));
      }
      setConsentsLoadError(false);
      // Always reset checkbox after submission so it never stays pre-checked.
      setPolicyConfirmed(false);
      setSubmitAlert({
        tone: "success",
        title: granted ? "Consentimiento otorgado y registrado" : "Revocación registrada",
        description: granted
          ? "Se ha añadido una nueva entrada al historial inmutable autorizando comunicaciones sobre eventos."
          : "Se ha añadido una nueva entrada de revocación al historial inmutable sin borrar registros anteriores.",
      });
    } catch {
      setSubmitAlert({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
    } finally {
      submittingRef.current = false;
      setIsSubmittingConsent(false);
    }
  };

  const handleGrantSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitConsentDecision(true);
  };

  const handleReloadConsents = async () => {
    if (isReloadingHistory) {
      return;
    }
    if (isBrowserOffline()) {
      setSubmitAlert({
        tone: "warning",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
      return;
    }

    setIsReloadingHistory(true);
    setSubmitAlert(null);
    try {
      const response = await fetch("/api/v1/athlete/consents", {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
        },
      });
      const payload = await readSafeJson(response);
      if (!response.ok) {
        const parsedError = parseProfileApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido cargar tu historial de consentimientos",
        );
        if (parsedError.requiresLogin) {
          router.push(PROFILE_SESSION_EXPIRED_HREF);
          return;
        }
        setConsentsLoadError(true);
        setSubmitAlert({
          tone: parsedError.status === 429 ? "warning" : "danger",
          title: parsedError.title,
          description: parsedError.description,
        });
        return;
      }

      const items = extractConsentListFromResponse(payload);
      if (items !== null) {
        setConsents(items);
        setConsentsLoadError(false);
      }
    } catch {
      setConsentsLoadError(true);
      setSubmitAlert({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
    } finally {
      setIsReloadingHistory(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="perfil-comunicaciones-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="perfil-comunicaciones-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Comunicaciones sobre eventos
          </h2>
          <StatusBadge
            tone={
              latestEventComms === null ? "info" : latestEventComms.granted ? "success" : "warning"
            }
            label={
              latestEventComms === null
                ? "Sin registro previo"
                : latestEventComms.granted
                  ? "Estado actual: Otorgado"
                  : "Estado actual: Revocado"
            }
          />
        </div>

        <div className="rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4">
          <p className="m-0 text-[12px] font-semibold tracking-[0.04em] text-[var(--oak-text-brand)]">
            Texto vigente · versión {PROFILE_CURRENT_CONSENT_VERSION}
          </p>
          <p className="m-0 mt-1.5 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
            {PROFILE_CURRENT_CONSENT_POLICY_SUMMARY_ES}
          </p>
        </div>

        <form
          noValidate
          onSubmit={handleGrantSubmit}
          aria-busy={isSubmittingConsent || undefined}
          className="flex flex-col gap-4"
        >
          {submitAlert ? (
            <InlineAlert
              tone={submitAlert.tone}
              title={submitAlert.title}
              description={submitAlert.description}
              liveMode="polite"
            />
          ) : null}

          <FormErrorSummary
            ref={summaryRef}
            errors={errorItems}
            liveStatusMessage={serverErrorAnnouncement}
          />

          <CheckboxField
            id={CONSENT_CHECKBOX_ID}
            name="eventCommunicationsConsent"
            label={`Autorizo comunicaciones sobre eventos (versión ${PROFILE_CURRENT_CONSENT_VERSION}).`}
            hint="Esta casilla nunca aparece premarcada. Cada cambio añade un registro nuevo sin modificar ni borrar entradas previas."
            optionalLabel
            checked={policyConfirmed}
            aria-disabled={isSubmittingConsent ? true : undefined}
            error={consentFieldError}
            onChange={(event) => {
              if (isSubmittingConsent) {
                return;
              }
              setPolicyConfirmed(event.target.checked);
              if (consentFieldError) {
                setConsentFieldError(undefined);
              }
            }}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              variant="primary"
              loading={isSubmittingConsent}
              loadingLabel="Registrando decisión..."
            >
              Otorgar consentimiento
            </Button>

            <Button
              type="button"
              variant="secondary"
              disabled={!isEventCommsActive}
              disabledReason={
                isEventCommsActive
                  ? undefined
                  : "No hay un consentimiento activo de comunicaciones que revocar."
              }
              loading={isSubmittingConsent}
              loadingLabel="Registrando revocación..."
              onClick={() => {
                void submitConsentDecision(false);
              }}
            >
              Revocar consentimiento
            </Button>
          </div>
        </form>
      </section>

      <section
        aria-labelledby="perfil-historial-consentimientos-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="perfil-historial-consentimientos-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Historial cronológico de consentimientos
          </h2>
          <StatusBadge
            tone="info"
            label={`${String(consents.length)} ${consents.length === 1 ? "registro" : "registros"}`}
          />
        </div>

        <p className="m-0 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Registro inmutable (append-only) ordenado del evento más reciente al más antiguo. Todas
          las marcas temporales se convierten de UTC a hora peninsular (Europe/Madrid).
        </p>

        {consentsLoadError ? (
          <InlineAlert
            tone="danger"
            title="No hemos podido cargar el historial"
            description="Tus registros siguen protegidos en el servidor. Puedes volver a intentarlo de forma segura."
            liveMode="polite"
            action={
              <Button
                variant="secondary"
                leadingIcon="action-retry"
                loading={isReloadingHistory}
                loadingLabel="Reintentando..."
                onClick={() => {
                  void handleReloadConsents();
                }}
              >
                Reintentar historial
              </Button>
            }
          />
        ) : consents.length === 0 ? (
          <div className="rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4">
            <p className="m-0 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
              Todavía no tienes registros de consentimiento visibles en este historial.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-[14px]">
                <caption className="sr-only">
                  Historial inmutable de consentimientos en hora Europe/Madrid
                </caption>
                <thead>
                  <tr className="border-b-2 border-[var(--oak-border-control-strong)] text-[var(--oak-text-brand)]">
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Fecha (Europe/Madrid)
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Propósito
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Versión
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Estado
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {consents.map((item) => (
                    <tr
                      key={item.id}
                      className="border-b border-[var(--oak-border-divider-decorative)] last:border-b-0"
                    >
                      <td className="px-3 py-3 whitespace-nowrap text-[var(--oak-text-primary)]">
                        {formatConsentDateMadrid(item.actedAtUtc)}
                      </td>
                      <td className="px-3 py-3 font-medium text-[var(--oak-text-primary)]">
                        {formatConsentPurposeLabel(item.purpose)}
                      </td>
                      <td className="px-3 py-3 text-[var(--oak-text-primary)]">
                        {item.consentVersion}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge
                          tone={item.granted ? "success" : "warning"}
                          label={item.granted ? "Otorgado" : "Revocado"}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="m-0 flex list-none flex-col gap-3 p-0 md:hidden">
              {consents.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge
                      tone={item.granted ? "success" : "warning"}
                      label={item.granted ? "Otorgado" : "Revocado"}
                    />
                    <span className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                      Versión {item.consentVersion}
                    </span>
                  </div>
                  <p className="m-0 text-[14px] font-semibold text-[var(--oak-text-primary)]">
                    {formatConsentPurposeLabel(item.purpose)}
                  </p>
                  <p className="m-0 text-[14px] text-[var(--oak-text-primary)]">
                    {formatConsentDateMadrid(item.actedAtUtc)}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section
        aria-labelledby="perfil-d109-heading"
        data-d109-status={D1_09_LOCK_STATUS}
        className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] p-5 text-[var(--oak-status-disabled-fg-on-light)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <OakIcon name="status-disabled" size={20} />
            <h2
              id="perfil-d109-heading"
              className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-primary)]"
            >
              Datos deshabilitados por política D1-09
            </h2>
          </div>
          <StatusBadge tone="disabled" label={D1_09_LOCK_STATUS} />
        </div>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          {D1_09_DEFAULT_MESSAGE_ES}
        </p>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          {D1_09_MINOR_PROFILE_MESSAGE_ES}
        </p>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Por este motivo, OAK no incluye formularios ni solicita DNI, NIE, pasaporte, alergias,
          grupo sanguíneo, afecciones médicas ni lesiones en tu perfil.
        </p>
      </section>

      <section
        aria-labelledby="perfil-rgpd-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <h2
          id="perfil-rgpd-heading"
          className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]"
        >
          Derechos RGPD y cierre de sesión
        </h2>
        <InlineAlert
          tone="info"
          title="Exportación y borrado RGPD (próxima fase)"
          description={PROFILE_GDPR_PHASE_NOTICE_ES}
          liveMode="off"
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            leadingIcon="action-logout"
            loading={isLoggingOut}
            loadingLabel="Cerrando sesión..."
            onClick={onLogout}
          >
            Cerrar sesión
          </Button>
        </div>
      </section>
    </div>
  );
}
