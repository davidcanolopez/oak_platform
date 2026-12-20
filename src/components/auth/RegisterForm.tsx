"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  Button,
  CheckboxField,
  FormErrorSummary,
  InlineAlert,
  TextField,
  type FormErrorItem,
} from "@/components/ui";
import type { RegisterAthleteRequest } from "@/shared/contracts/auth";
import {
  extractNeutralMessage,
  isValidEmailAddress,
  NETWORK_ERROR_ES,
  NEUTRAL_REGISTER_NOTICE_ES,
  parseAuthApiError,
  PRIVACY_CONSENT_VERSION,
  readSafeJson,
  sanitizeOptionalReturnTo,
  type AuthNotice,
} from "./auth-client";

export interface RegisterFormProps {
  returnTo?: string;
  initialNotice?: AuthNotice;
}

interface RegisterFieldErrors {
  email?: string;
  password?: string;
  acceptPrivacyPolicy?: string;
}

const EMAIL_FIELD_ID = "register-email";
const PASSWORD_FIELD_ID = "register-password";
const PRIVACY_FIELD_ID = "register-privacy";

/**
 * Accessible athlete signup form backed by POST /api/v1/auth/register with non-enumerating 202 response.
 */
export function RegisterForm({ returnTo, initialNotice }: RegisterFormProps) {
  const safeReturnTo = sanitizeOptionalReturnTo(returnTo);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptPrivacyPolicy, setAcceptPrivacyPolicy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
  const [submitAlert, setSubmitAlert] = useState<AuthNotice | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitErrorFocusCount, setSubmitErrorFocusCount] = useState(0);
  const [serverFieldErrorAnnouncement, setServerFieldErrorAnnouncement] = useState<
    string | undefined
  >(undefined);
  const submittingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);

  const errorItems: FormErrorItem[] = [
    ...(fieldErrors.email
      ? [{ fieldId: EMAIL_FIELD_ID, label: "Correo electrónico", message: fieldErrors.email }]
      : []),
    ...(fieldErrors.password
      ? [{ fieldId: PASSWORD_FIELD_ID, label: "Contraseña", message: fieldErrors.password }]
      : []),
    ...(fieldErrors.acceptPrivacyPolicy
      ? [
          {
            fieldId: PRIVACY_FIELD_ID,
            label: "Política de privacidad",
            message: fieldErrors.acceptPrivacyPolicy,
          },
        ]
      : []),
  ];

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
    const nextErrors: RegisterFieldErrors = {};

    if (trimmedEmail.length === 0) {
      nextErrors.email = "Introduce tu correo electrónico.";
    } else if (!isValidEmailAddress(trimmedEmail)) {
      nextErrors.email = "Introduce un correo electrónico con formato válido.";
    }

    if (password.length < 12 || password.length > 128) {
      nextErrors.password = "La contraseña debe tener entre 12 y 128 caracteres.";
    }

    if (!acceptPrivacyPolicy) {
      nextErrors.acceptPrivacyPolicy =
        "Debes aceptar la política de privacidad para crear tu cuenta.";
    }

    if (nextErrors.email || nextErrors.password || nextErrors.acceptPrivacyPolicy) {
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

    const requestBody: RegisterAthleteRequest = {
      email: trimmedEmail,
      password,
      acceptPrivacyPolicy: true,
      privacyConsentVersion: PRIVACY_CONSENT_VERSION,
      ...(safeReturnTo ? { returnTo: safeReturnTo } : {}),
    };

    try {
      const response = await fetch("/api/v1/auth/register", {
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
          "No hemos podido completar el registro",
        );

        const mappedFieldErrors: RegisterFieldErrors = {};
        for (const item of parsedError.fieldErrors) {
          switch (item.field) {
            case "email":
              mappedFieldErrors.email = item.message;
              break;
            case "password":
              mappedFieldErrors.password = item.message;
              break;
            case "acceptPrivacyPolicy":
            case "privacyConsentVersion":
              mappedFieldErrors.acceptPrivacyPolicy = item.message;
              break;
            default:
              break;
          }
        }

        const mappedFieldCount = Object.keys(mappedFieldErrors).length;
        const hasMappedFieldErrors = mappedFieldCount > 0;
        setFieldErrors(mappedFieldErrors);
        setServerFieldErrorAnnouncement(
          hasMappedFieldErrors
            ? mappedFieldCount === 1
              ? "Revisa el campo señalado en el formulario (1 error)."
              : `Revisa los campos señalados en el formulario (${String(mappedFieldCount)} errores).`
            : undefined,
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

      const neutralMessage = extractNeutralMessage(payload, NEUTRAL_REGISTER_NOTICE_ES);
      setPassword("");
      setShowPassword(false);
      setAcceptPrivacyPolicy(false);
      setSubmitAlert({
        tone: "success",
        title: "Solicitud registrada",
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
      {initialNotice ? (
        <InlineAlert
          tone={initialNotice.tone}
          title={initialNotice.title}
          description={initialNotice.description}
          liveMode="polite"
        />
      ) : null}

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
        hint="Te enviaremos un enlace de verificación a esta dirección."
        required
        readOnly={isSubmitting}
        value={email}
        error={fieldErrors.email}
        onChange={(event) => {
          setEmail(event.target.value);
          if (fieldErrors.email) {
            setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }
        }}
      />

      <TextField
        id={PASSWORD_FIELD_ID}
        name="password"
        type="password"
        passwordToggle
        passwordVisible={showPassword}
        onPasswordVisibleChange={setShowPassword}
        label="Contraseña"
        autoComplete="new-password"
        hint="Debe tener entre 12 y 128 caracteres."
        required
        readOnly={isSubmitting}
        value={password}
        error={fieldErrors.password}
        onChange={(event) => {
          setPassword(event.target.value);
          if (fieldErrors.password) {
            setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }
        }}
      />

      <CheckboxField
        id={PRIVACY_FIELD_ID}
        name="acceptPrivacyPolicy"
        label={`Acepto la política de privacidad vigente (versión ${PRIVACY_CONSENT_VERSION}).`}
        hint="No pedimos DNI ni datos de salud. Podrás completar tu nombre en tu perfil tras verificar la cuenta."
        required
        aria-disabled={isSubmitting ? true : undefined}
        checked={acceptPrivacyPolicy}
        error={fieldErrors.acceptPrivacyPolicy}
        onChange={(event) => {
          if (isSubmitting) {
            return;
          }
          setAcceptPrivacyPolicy(event.target.checked);
          if (fieldErrors.acceptPrivacyPolicy) {
            setFieldErrors((prev) => ({ ...prev, acceptPrivacyPolicy: undefined }));
          }
        }}
      />

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isSubmitting}
        loadingLabel="Creando cuenta..."
      >
        Crear cuenta de deportista
      </Button>
    </form>
  );
}
