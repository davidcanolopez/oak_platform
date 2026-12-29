"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppNavigation, InlineAlert } from "@/components/ui";
import { isBrowserOffline, parseProApiError, readSafeJson } from "./pro-events-api";
import { PRO_NETWORK_ERROR_ES, type ProNotice } from "./pro-events-format";

export interface ProHeaderNavProps {
  readonly currentPath: string;
  readonly activeEventId?: string;
  readonly displayName?: string | null;
}

/**
 * Client wrapper around AppNavigation mode="pro" keeping user session free of email and userId.
 */
export function ProHeaderNav({ currentPath, activeEventId, displayName }: ProHeaderNavProps) {
  const router = useRouter();
  const [logoutError, setLogoutError] = useState<ProNotice | null>(null);
  const loggingOutRef = useRef(false);

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) {
      return;
    }
    if (isBrowserOffline()) {
      setLogoutError({
        tone: "warning",
        title: "Sin conexión para cerrar sesión",
        description: PRO_NETWORK_ERROR_ES,
      });
      return;
    }

    loggingOutRef.current = true;
    setLogoutError(null);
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
      const parsed = parseProApiError(
        response.status,
        payload,
        response.headers.get("Retry-After"),
        "No hemos podido cerrar tu sesión",
      );
      setLogoutError({
        tone: "danger",
        title: parsed.title,
        description: parsed.description,
      });
    } catch {
      setLogoutError({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PRO_NETWORK_ERROR_ES,
      });
    } finally {
      loggingOutRef.current = false;
    }
  }, [router]);

  return (
    <>
      {/* Scoped wrap override for upstream AppNavigation mode="pro" at 768px without editing src/components/ui/** */}
      <div className="contents [&_header_nav]:min-w-0 [&_header_nav]:flex-wrap [&_header>div>div:first-child]:min-w-0 [&_header>div>div:first-child]:flex-wrap">
        <AppNavigation
          mode="pro"
          currentPath={currentPath}
          activeEventId={activeEventId}
          user={{
            displayName: displayName && displayName.trim().length > 0 ? displayName : "Mi cuenta",
            hasActiveOrganizerMembership: true,
          }}
          onLogout={() => {
            void handleLogout();
          }}
        />
      </div>
      {logoutError ? (
        <div className="mx-auto w-full max-w-[var(--oak-container-max-width)] px-4 pt-4 sm:px-6 md:px-8">
          <InlineAlert
            tone={logoutError.tone}
            title={logoutError.title}
            description={logoutError.description}
            liveMode="polite"
            onDismiss={() => setLogoutError(null)}
          />
        </div>
      ) : null}
    </>
  );
}
