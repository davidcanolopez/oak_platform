"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNavigation, InlineAlert } from "@/components/ui";
import {
  isBrowserOffline,
  parseProfileApiError,
  PROFILE_NETWORK_ERROR_ES,
  PROFILE_PATH,
  readSafeJson,
  type ProfileNotice,
} from "./profile-client";

export interface ProfileHeaderNavProps {
  readonly displayName?: string | null;
  readonly hasActiveOrganizerMembership?: boolean;
  readonly onLogout?: () => void;
  readonly logoutError?: ProfileNotice | null;
  readonly onDismissLogoutError?: () => void;
}

/**
 * Client wrapper around AppNavigation for /perfil keeping user projection free of email/userId.
 */
export function ProfileHeaderNav({
  displayName,
  hasActiveOrganizerMembership = false,
  onLogout,
  logoutError,
  onDismissLogoutError,
}: ProfileHeaderNavProps) {
  const router = useRouter();
  const [internalLogoutError, setInternalLogoutError] = useState<ProfileNotice | null>(null);
  const loggingOutRef = useRef(false);

  const handleFallbackLogout = useCallback(async () => {
    if (loggingOutRef.current) {
      return;
    }
    if (isBrowserOffline()) {
      setInternalLogoutError({
        tone: "warning",
        title: "Sin conexión para cerrar sesión",
        description: PROFILE_NETWORK_ERROR_ES,
      });
      return;
    }

    loggingOutRef.current = true;
    setInternalLogoutError(null);
    try {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
        },
      });
      if (response.ok || response.status === 401) {
        router.push("/");
        router.refresh();
        return;
      }
      const payload = await readSafeJson(response);
      const parsed = parseProfileApiError(
        response.status,
        payload,
        response.headers.get("Retry-After"),
        "No hemos podido cerrar tu sesión",
      );
      setInternalLogoutError({
        tone: "danger",
        title: parsed.title,
        description: parsed.description,
      });
    } catch {
      setInternalLogoutError({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
    } finally {
      loggingOutRef.current = false;
    }
  }, [router]);

  const effectiveError = logoutError ?? internalLogoutError;
  const handleDismiss = onDismissLogoutError ?? (() => setInternalLogoutError(null));

  return (
    <>
      <AppNavigation
        mode="athlete"
        currentPath={PROFILE_PATH}
        user={{
          displayName: displayName && displayName.trim().length > 0 ? displayName : "Mi cuenta",
          hasActiveOrganizerMembership,
        }}
        onLogout={onLogout ?? (() => void handleFallbackLogout())}
      />
      {effectiveError ? (
        <div className="mx-auto w-full max-w-[var(--oak-container-max-width)] px-4 pt-4 sm:px-6 md:px-8">
          <InlineAlert
            tone={effectiveError.tone}
            title={effectiveError.title}
            description={effectiveError.description}
            liveMode="polite"
            onDismiss={handleDismiss}
          />
        </div>
      ) : null}
    </>
  );
}
