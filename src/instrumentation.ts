import * as Sentry from "@sentry/nextjs";
import {
  resolveSentryRuntimeConfig,
  sanitizeRequestHeaders,
} from "@/modules/audit-observability/infrastructure/sentry-sanitizer";

export async function register(): Promise<void> {
  const config = resolveSentryRuntimeConfig();
  if (!config.enabled || !config.dsn) {
    return;
  }

  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  } else if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError: typeof Sentry.captureRequestError = (error, request, errorContext) => {
  const config = resolveSentryRuntimeConfig();
  if (!config.enabled || !config.dsn) {
    return;
  }

  try {
    Sentry.captureRequestError(
      error,
      {
        ...request,
        headers: sanitizeRequestHeaders(request.headers),
      },
      errorContext,
    );
  } catch {
    // Non-blocking graceful degradation when Sentry is unreachable.
  }
};
