import * as Sentry from "@sentry/nextjs";
import { initializeSentryRuntime } from "@/modules/audit-observability/infrastructure/sentry-sanitizer";

initializeSentryRuntime((options) => Sentry.init(options));
