"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Button,
  FormErrorSummary,
  InlineAlert,
  TextField,
  type FormErrorItem,
} from "@/components/ui";
import type { PasswordRecoveryRequest } from "@/shared/contracts/auth";
import {
  extractNeutralMessage,
  isValidEmailAddress,
  NETWORK_ERROR_ES,
  NEUTRAL_RECOVER_NOTICE_ES,
  parseAuthApiError,
  readSafeJson,
  type AuthNotice,
} from "./auth-client";

interface RecoverFieldErrors {
  email?: string;
}

const EMAIL_FIELD_ID = "recover-email";

/**
 * Accessible password recovery form backed by POST /api/v1/auth/recover with non-enumerating 202 response.
 */
export function RecoverAccessForm() {
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<RecoverFieldErrors>({});
  const [submitAlert, setSubmitAlert] = useState<AuthNotice | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitErrorFocusCount, setSubmitErrorFocusCount] = useState(0);
  const [serverFieldErrorAnnouncement, setServerFieldErrorAnnouncement] = useState<
    string | undefined
  >(undefined);
  const submittingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);

  const errorItems: FormErrorItem[] = fieldErrors.email
    ? [{ fieldId: EMAIL_FIELD_ID, label: "Correo electrónico", message: fieldErrors.email }]
    : [];

  useEffect(() => {
    if (!shouldFocusSummaryRef.current || errorItems.length === 0) {
      return;
    }
    shouldFocusSummaryRef.current = false;
    summaryRef.current?.focus();
  }, [errorItems.length, submitErrorFocusCount]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    const trimmedEmail = email.trim();
    const nextErrors: RecoverFieldErrors = {};

    if (trimmedEmail.length === 0) {
      nextErrors.email = "Introduce tu correo electrónico.";
    } else if (!isValidEmailAddress(trimmedEmail)) {
      nextErrors.email = "Introduce un correo electrónico con formato válido.";
    }

    if (nextErrors.email) {
      setFieldErrors(nextErrors);
      setSubmitAlert(null);
      setServerFieldErrorAnnouncement(undefined);
      shouldFocusSummaryRef.current = true;
      setSubmitErrorFocusCount((prev) => prev + 1);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setSubmitAlert(null);
    setServerFieldErrorAnnouncement(undefined);

    const requestBody: PasswordRecoveryRequest = {
      email: trimmedEmail,
    };

    try {
      const response = await fetch("/api/v1/auth/recover", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsedError = parseAuthApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido procesar la solicitud",
        );

        const mappedFieldErrors: RecoverFieldErrors = {};
        for (const item of parsedError.fieldErrors) {
          if (item.field === "email") {
            mappedFieldErrors.email = item.message;
          }
        }

        const hasMappedFieldErrors = Object.keys(mappedFieldErrors).length > 0;
        setFieldErrors(mappedFieldErrors);
        setServerFieldErrorAnnouncement(
          hasMappedFieldErrors ? "Revisa el campo señalado en el formulario (1 error)." : undefined,
        );
        setSubmitAlert(
          hasMappedFieldErrors
            ? null
            : {
                tone: "danger",
                title: parsedError.title,
                description: parsedError.description,
              },
        );
        return;
      }

      const neutralMessage = extractNeutralMessage(payload, NEUTRAL_RECOVER_NOTICE_ES);
      setSubmitAlert({
        tone: "success",
        title: "Solicitud recibida",
        description: neutralMessage,
      });
    } catch {
      setSubmitAlert({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: NETWORK_ERROR_ES,
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      aria-busy={isSubmitting || undefined}
      className="flex flex-col gap-4"
    >
      {submitAlert ? (
        <InlineAlert
          tone={submitAlert.tone}
          title={submitAlert.title}
          description={submitAlert.description}
          liveMode={submitAlert.tone === "success" ? "polite" : undefined}
        />
      ) : null}

      <FormErrorSummary
        ref={summaryRef}
        errors={errorItems}
        liveStatusMessage={serverFieldErrorAnnouncement}
      />

      <TextField
        id={EMAIL_FIELD_ID}
        name="email"
        type="email"
        label="Correo electrónico"
        autoComplete="email"
        inputMode="email"
        hint="Por seguridad, mostraremos el mismo mensaje exista o no una cuenta con ese correo."
        required
        readOnly={isSubmitting}
        value={email}
        error={fieldErrors.email}
        onChange={(event) => {
          setEmail(event.target.value);
          if (fieldErrors.email) {
            setFieldErrors({});
          }
        }}
      />

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isSubmitting}
        loadingLabel="Enviando solicitud..."
      >
        Solicitar instrucciones de acceso
      </Button>
    </form>
  );
}
