import { cookies, headers } from "next/headers";
import {
  createAnonymousActorContext,
  getActorContextFromRequest,
  parseCookieHeader,
  type ActiveOrganizationContext,
  type ActorContext,
} from "@/modules/identity";
import type { ProOrgSummaryClient } from "./pro-events-format";

const DEFAULT_SYNTHETIC_ORIGIN = "http://localhost:3000";

function hasAuthCookie(cookieHeader: string): boolean {
  if (!cookieHeader) {
    return false;
  }
  return parseCookieHeader(cookieHeader).some(
    (entry) => entry.name.startsWith("sb-") && entry.value.length > 0,
  );
}

function buildSyntheticOrigin(headerStore: Headers): string {
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  if (!host || !/^[a-zA-Z0-9.:-]+$/.test(host.trim())) {
    return DEFAULT_SYNTHETIC_ORIGIN;
  }
  const protoHeader = headerStore.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const protocol = protoHeader === "https" ? "https" : "http";
  return `${protocol}://${host.trim()}`;
}

/**
 * Resolves the current SSR ActorContext from Next.js cookies/headers via @/modules/identity,
 * degrading safely to anonymous on missing request scope or lookup errors.
 * All /pro routes MUST fail closed (redirect or 403) when unauthenticated or unauthorized.
 */
export async function resolveProSsrActor(): Promise<ActorContext> {
  try {
    const headerStore = await headers();
    const cookieStore = await cookies();
    const rawHeaderCookie = headerStore.get("cookie")?.trim() ?? "";
    const cookieHeader =
      rawHeaderCookie.length > 0
        ? rawHeaderCookie
        : cookieStore
            .getAll()
            .map((entry) => `${entry.name}=${entry.value}`)
            .join("; ");

    if (!hasAuthCookie(cookieHeader)) {
      return createAnonymousActorContext();
    }

    const syntheticHeaders = new Headers();
    syntheticHeaders.set("cookie", cookieHeader);

    const host = headerStore.get("host");
    if (host) {
      syntheticHeaders.set("host", host);
    }
    const forwardedProto = headerStore.get("x-forwarded-proto");
    if (forwardedProto) {
      syntheticHeaders.set("x-forwarded-proto", forwardedProto);
    }
    const correlationId = headerStore.get("x-correlation-id");
    if (correlationId) {
      syntheticHeaders.set("x-correlation-id", correlationId);
    }

    const syntheticRequest = new Request(`${buildSyntheticOrigin(headerStore)}/`, {
      method: "GET",
      headers: syntheticHeaders,
    });

    return await getActorContextFromRequest(syntheticRequest);
  } catch {
    return createAnonymousActorContext();
  }
}

export function toProOrgSummaries(
  activeOrganizations: readonly ActiveOrganizationContext[],
): ProOrgSummaryClient[] {
  return activeOrganizations.map((org) => ({
    organizationId: org.organizationId,
    slug: org.slug,
    displayName: org.displayName,
    orgRole: org.orgRole,
  }));
}
