import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveAppEnvLabel } from "@/modules/audit-observability";
import { getPublicEnv } from "@/shared/public-env";
import { forbiddenOriginError } from "../domain/auth-errors";

export const OAK_AUTH_COOKIE_NAME = "sb-oak-auth-token";

export interface CookieEntry {
  readonly name: string;
  readonly value: string;
}

export interface CookieToSet {
  readonly name: string;
  readonly value: string;
  readonly options: CookieOptions;
}

export interface RequestCookieJar {
  getAll(): CookieEntry[];
  setAll(cookiesToSet: CookieToSet[]): void;
  clearAuthCookies(): void;
  getPendingCookies(): readonly CookieToSet[];
  applyToResponse(response: {
    cookies: { set(name: string, value: string, options?: CookieOptions): unknown };
  }): void;
}

export interface GatewaySessionUser {
  readonly userId: string;
  readonly email: string | null;
  readonly emailVerifiedAtUtc: string | null;
  readonly aal2Verified: boolean;
}

export type GatewaySignUpResult =
  | {
      readonly kind: "created";
      readonly userId: string;
      readonly emailVerifiedAtUtc: string | null;
    }
  | {
      readonly kind: "existing_obfuscated";
    };

export type GatewaySignInResult =
  | {
      readonly ok: true;
      readonly userId: string;
      readonly email: string;
      readonly emailVerifiedAtUtc: string;
      readonly aal2Verified: boolean;
    }
  | {
      readonly ok: false;
      readonly reason: "INVALID_CREDENTIALS" | "EMAIL_NOT_VERIFIED";
    };

export interface AuthGateway {
  getSessionUser(): Promise<GatewaySessionUser | null>;
  signUp(input: {
    readonly email: string;
    readonly password: string;
    readonly emailRedirectTo?: string;
  }): Promise<GatewaySignUpResult>;
  signInWithPassword(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<GatewaySignInResult>;
  resetPasswordForEmail(input: {
    readonly email: string;
    readonly redirectTo?: string;
  }): Promise<void>;
  signOut(): Promise<void>;
}

export type SupabaseServerClientFactory = (
  supabaseUrl: string,
  supabaseKey: string,
  options: {
    cookieOptions: CookieOptions & { name: string };
    cookies: {
      getAll: () => CookieEntry[];
      setAll: (cookiesToSet: CookieToSet[]) => void;
    };
  },
) => SupabaseClient;

function safeUrlOrigin(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

export function shouldUseSecureCookie(
  requestUrl: string,
  headers?: Headers | null,
  appUrl?: string,
  appEnv: string = resolveAppEnvLabel(),
): boolean {
  if (appEnv === "production" || appEnv === "staging" || appEnv === "preview") {
    return true;
  }

  if (appUrl && appUrl.trim().toLowerCase().startsWith("https://")) {
    return true;
  }

  const parsedRequest = safeUrlOrigin(requestUrl);
  if (parsedRequest?.protocol === "https:") {
    return true;
  }

  const forwardedProto = headers?.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  return forwardedProto === "https";
}

export function parseCookieHeader(cookieHeader: string | null): CookieEntry[] {
  if (!cookieHeader || cookieHeader.trim().length === 0) {
    return [];
  }

  const entries: CookieEntry[] = [];
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const separatorIdx = trimmed.indexOf("=");
    if (separatorIdx <= 0) {
      continue;
    }
    const name = trimmed.slice(0, separatorIdx).trim();
    const rawValue = trimmed.slice(separatorIdx + 1).trim();
    if (name.length === 0) {
      continue;
    }
    try {
      entries.push({ name, value: decodeURIComponent(rawValue) });
    } catch {
      entries.push({ name, value: rawValue });
    }
  }
  return entries;
}

export function createRequestCookieJar(
  request: Request,
  options?: {
    readonly appUrl?: string;
    readonly appEnv?: string;
  },
): RequestCookieJar {
  const isSecure = shouldUseSecureCookie(
    request.url,
    request.headers,
    options?.appUrl,
    options?.appEnv,
  );
  const currentCookies = new Map<string, string>();
  for (const cookie of parseCookieHeader(request.headers.get("cookie"))) {
    currentCookies.set(cookie.name, cookie.value);
  }

  const pendingMutations = new Map<string, CookieToSet>();

  function enforceCookieOptions(inputOptions?: CookieOptions): CookieOptions {
    return {
      ...inputOptions,
      path: inputOptions?.path ?? "/",
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
    };
  }

  return {
    getAll(): CookieEntry[] {
      return Array.from(currentCookies.entries()).map(([name, value]) => ({ name, value }));
    },
    setAll(cookiesToSet: CookieToSet[]): void {
      for (const item of cookiesToSet) {
        const hardenedOptions = enforceCookieOptions(item.options);
        if (item.value === "" || hardenedOptions.maxAge === 0) {
          currentCookies.delete(item.name);
        } else {
          currentCookies.set(item.name, item.value);
        }
        pendingMutations.set(item.name, {
          name: item.name,
          value: item.value,
          options: hardenedOptions,
        });
      }
    },
    clearAuthCookies(): void {
      const namesToClear = new Set<string>([OAK_AUTH_COOKIE_NAME]);
      for (const name of currentCookies.keys()) {
        if (name.startsWith("sb-")) {
          namesToClear.add(name);
        }
      }
      for (const name of pendingMutations.keys()) {
        if (name.startsWith("sb-")) {
          namesToClear.add(name);
        }
      }

      const expiredOptions = enforceCookieOptions({
        path: "/",
        maxAge: 0,
        expires: new Date(0),
      });

      for (const name of namesToClear) {
        currentCookies.delete(name);
        pendingMutations.set(name, {
          name,
          value: "",
          options: expiredOptions,
        });
      }
    },
    getPendingCookies(): readonly CookieToSet[] {
      return Array.from(pendingMutations.values());
    },
    applyToResponse(response): void {
      for (const item of pendingMutations.values()) {
        response.cookies.set(item.name, item.value, item.options);
      }
    },
  };
}

function isLocalLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1";
}

function isAllowedOriginUrl(
  candidate: URL,
  expectedOrigin: URL,
  requestUrl: URL | null,
  isLocalOrTest: boolean,
): boolean {
  if (candidate.origin.toLowerCase() === expectedOrigin.origin.toLowerCase()) {
    return true;
  }

  if (
    isLocalOrTest &&
    requestUrl &&
    candidate.protocol === requestUrl.protocol &&
    isLocalLoopbackHostname(candidate.hostname) &&
    isLocalLoopbackHostname(requestUrl.hostname) &&
    candidate.port === requestUrl.port
  ) {
    return true;
  }

  return false;
}

export function assertSameOriginMutation(
  request: Request,
  options?: {
    readonly allowedOrigin?: string;
    readonly appEnv?: string;
  },
): void {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite !== undefined && secFetchSite !== "same-origin") {
    throw forbiddenOriginError();
  }

  const appEnv = options?.appEnv ?? resolveAppEnvLabel();
  const isLocalOrTest = appEnv === "local" || appEnv === "test";
  const resolvedAppUrl = options?.allowedOrigin ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
  const expectedOrigin = safeUrlOrigin(resolvedAppUrl);
  if (!expectedOrigin) {
    throw forbiddenOriginError();
  }

  const requestUrl = safeUrlOrigin(request.url);
  const rawHost = request.headers.get("host")?.trim().toLowerCase();
  if (rawHost !== undefined) {
    const hostMatchesExpected = rawHost === expectedOrigin.host.toLowerCase();
    const hostMatchesLocalRequest =
      isLocalOrTest &&
      requestUrl !== null &&
      rawHost === requestUrl.host.toLowerCase() &&
      isLocalLoopbackHostname(requestUrl.hostname);

    if (!hostMatchesExpected && !hostMatchesLocalRequest) {
      throw forbiddenOriginError();
    }
  }

  const rawOrigin = request.headers.get("origin");
  if (rawOrigin !== null) {
    const trimmedOrigin = rawOrigin.trim();
    if (trimmedOrigin.length === 0 || trimmedOrigin.toLowerCase() === "null") {
      throw forbiddenOriginError();
    }
    const parsedOrigin = safeUrlOrigin(trimmedOrigin);
    if (
      !parsedOrigin ||
      !isAllowedOriginUrl(parsedOrigin, expectedOrigin, requestUrl, isLocalOrTest)
    ) {
      throw forbiddenOriginError();
    }
    if (rawHost && parsedOrigin.host.toLowerCase() !== rawHost) {
      throw forbiddenOriginError();
    }
    return;
  }

  const rawReferer = request.headers.get("referer");
  if (rawReferer !== null) {
    const parsedReferer = safeUrlOrigin(rawReferer.trim());
    if (
      !parsedReferer ||
      !isAllowedOriginUrl(parsedReferer, expectedOrigin, requestUrl, isLocalOrTest)
    ) {
      throw forbiddenOriginError();
    }
    return;
  }

  if (!isLocalOrTest && secFetchSite !== "same-origin") {
    throw forbiddenOriginError();
  }
}

export interface CreateSupabaseSsrAuthGatewayOptions {
  readonly cookies: RequestCookieJar;
  readonly supabaseUrl?: string;
  readonly supabaseAnonKey?: string;
  readonly isSecureCookie?: boolean;
  readonly clientFactory?: SupabaseServerClientFactory;
}

const defaultClientFactory: SupabaseServerClientFactory = (url, key, options) =>
  createServerClient(url, key, options);

export function createSupabaseSsrAuthGateway(
  options: CreateSupabaseSsrAuthGatewayOptions,
): AuthGateway {
  const clientFactory = options.clientFactory ?? defaultClientFactory;
  const isSecure = options.isSecureCookie ?? false;

  function resolveSupabaseCredentials(): { readonly url: string; readonly anonKey: string } {
    if (options.supabaseUrl && options.supabaseAnonKey) {
      return { url: options.supabaseUrl, anonKey: options.supabaseAnonKey };
    }
    const publicEnv = getPublicEnv();
    return {
      url: options.supabaseUrl ?? publicEnv.NEXT_PUBLIC_SUPABASE_URL,
      anonKey: options.supabaseAnonKey ?? publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    };
  }

  function createRequestClient(persistCookies: boolean): SupabaseClient {
    const { url, anonKey } = resolveSupabaseCredentials();
    return clientFactory(url, anonKey, {
      cookieOptions: {
        name: OAK_AUTH_COOKIE_NAME,
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: isSecure,
      },
      cookies: {
        getAll: () => (persistCookies ? options.cookies.getAll() : []),
        setAll: (cookiesToSet) => {
          if (persistCookies) {
            options.cookies.setAll(cookiesToSet);
          }
        },
      },
    });
  }

  async function resolveAal2Verified(client: SupabaseClient): Promise<boolean> {
    try {
      const aalResult = await client.auth.mfa.getAuthenticatorAssuranceLevel();
      return aalResult.data?.currentLevel === "aal2";
    } catch {
      return false;
    }
  }

  return {
    async getSessionUser(): Promise<GatewaySessionUser | null> {
      const client = createRequestClient(true);
      const { data, error } = await client.auth.getUser();
      if (error || !data.user) {
        return null;
      }

      const aal2Verified = await resolveAal2Verified(client);
      return {
        userId: data.user.id,
        email: data.user.email ?? null,
        emailVerifiedAtUtc: data.user.email_confirmed_at ?? null,
        aal2Verified,
      };
    },

    async signUp(input): Promise<GatewaySignUpResult> {
      // Do not emit session cookies on registration to preserve TM-07 non-enumeration parity.
      const client = createRequestClient(false);
      const { data, error } = await client.auth.signUp({
        email: input.email,
        password: input.password,
        ...(input.emailRedirectTo ? { options: { emailRedirectTo: input.emailRedirectTo } } : {}),
      });

      if (error) {
        const code = (error.code ?? "").toLowerCase();
        if (
          code === "user_already_exists" ||
          code === "email_exists" ||
          error.status === 422 ||
          /already/i.test(error.message)
        ) {
          return { kind: "existing_obfuscated" };
        }
        return { kind: "existing_obfuscated" };
      }

      if (
        !data.user ||
        (Array.isArray(data.user.identities) && data.user.identities.length === 0)
      ) {
        return { kind: "existing_obfuscated" };
      }

      return {
        kind: "created",
        userId: data.user.id,
        emailVerifiedAtUtc: data.user.email_confirmed_at ?? null,
      };
    },

    async signInWithPassword(input): Promise<GatewaySignInResult> {
      const client = createRequestClient(true);
      const { data, error } = await client.auth.signInWithPassword({
        email: input.email,
        password: input.password,
      });

      if (error || !data.user) {
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      }

      if (!data.user.email_confirmed_at) {
        await client.auth.signOut({ scope: "local" }).catch(() => undefined);
        options.cookies.clearAuthCookies();
        return { ok: false, reason: "EMAIL_NOT_VERIFIED" };
      }

      const aal2Verified = await resolveAal2Verified(client);
      return {
        ok: true,
        userId: data.user.id,
        email: data.user.email ?? input.email,
        emailVerifiedAtUtc: data.user.email_confirmed_at,
        aal2Verified,
      };
    },

    async resetPasswordForEmail(input): Promise<void> {
      const client = createRequestClient(false);
      await client.auth
        .resetPasswordForEmail(
          input.email,
          input.redirectTo ? { redirectTo: input.redirectTo } : undefined,
        )
        .catch(() => undefined);
    },

    async signOut(): Promise<void> {
      const client = createRequestClient(true);
      const globalResult = await client.auth
        .signOut({ scope: "global" })
        .catch(() => ({ error: new Error("signout_global_failed") }));
      if (globalResult.error) {
        await client.auth.signOut({ scope: "local" }).catch(() => undefined);
      }
      options.cookies.clearAuthCookies();
    },
  };
}
