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
import {
  DEFAULT_SAFE_RETURN_TO,
  resolveSafeInternalReturnTo,
} from "@/modules/identity/domain/return-to";
import type { LoginPasswordRequest } from "@/shared/contracts/auth";
import {
  extractPendingFavouriteIntent,
  extractSafeRedirectTo,
  isValidEmailAddress,
  NETWORK_ERROR_ES,
  parseAuthApiError,
  readSafeJson,
  sanitizeOptionalReturnTo,
  type AuthNotice,
} from "./auth-client";

export interface LoginFormProps {
  returnTo?: string;
  initialNotice?: AuthNotice;
  onNavigate?: (destination: string) => void;
}

interface LoginFieldErrors {
  email?: string;
  password?: string;
}

const EMAIL_FIELD_ID = "login-email";
const PASSWORD_FIELD_ID = "login-password";

/**
 * Accessible password login form backed by POST /api/v1/auth/login with same-origin SSR cookies.
 */
export function LoginForm({ returnTo, initialNotice, onNavigate }: LoginFormProps) {
  const safeReturnTo = sanitizeOptionalReturnTo(returnTo);
  const pendingIntent = extractPendingFavouriteIntent(safeReturnTo);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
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
    const nextErrors: LoginFieldErrors = {};

    if (trimmedEmail.length === 0) {
      nextErrors.email = "Introduce tu correo electrónico.";
    } else if (!isValidEmailAddress(trimmedEmail)) {
      nextErrors.email = "Introduce un correo electrónico con formato válido.";
    }

    if (password.length === 0) {
      nextErrors.password = "Introduce tu contraseña.";
    }

    if (nextErrors.email || nextErrors.password) {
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

    const requestBody: LoginPasswordRequest = {
      email: trimmedEmail,
      password,
      ...(safeReturnTo ? { returnTo: safeReturnTo } : {}),
      ...(pendingIntent ? { pendingIntent } : {}),
    };

    try {
      const response = await fetch("/api/v1/auth/login", {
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
          "No hemos podido iniciar sesión",
        );

        const mappedFieldErrors: LoginFieldErrors = {};
        for (const item of parsedError.fieldErrors) {
          switch (item.field) {
            case "email":
              mappedFieldErrors.email = item.message;
              break;
            case "password":
              mappedFieldErrors.password = item.message;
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

      const fallbackDestination = safeReturnTo ?? DEFAULT_SAFE_RETURN_TO;
      const serverRedirectTo = extractSafeRedirectTo(payload);
      const destination = resolveSafeInternalReturnTo(serverRedirectTo, fallbackDestination);

      if (onNavigate) {
        onNavigate(destination);
      } else {
        window.location.assign(destination);
      }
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

      {pendingIntent ? (
        <InlineAlert
          tone="info"
          title="Continuar para guardar tu reto"
          description="Tras iniciar sesión guardaremos este reto en Favoritos y volverás a tu búsqueda."
          liveMode="polite"
        />
      ) : null}

      {submitAlert ? (
        <InlineAlert
          tone={submitAlert.tone}
          title={submitAlert.title}
          description={submitAlert.description}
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
        label="Contraseña"
        autoComplete="current-password"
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

      <Button
        type="submit"
        variant="primary"
        fullWidth
        loading={isSubmitting}
        loadingLabel="Iniciando sesión..."
      >
        Entrar en mi cuenta
      </Button>
    </form>
  );
}
