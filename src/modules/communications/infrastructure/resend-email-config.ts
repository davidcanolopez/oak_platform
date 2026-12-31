import { isAllowedSyntheticEmail } from "@/modules/audit-observability";
import {
  validateConfirmationEmailConfig,
  type ConfirmationEmailConfigResult,
} from "../domain/confirmation-outbox";

export function resolveConfirmationEmailConfig(
  rawEnv: Readonly<Record<string, string | undefined>> = process.env,
): ConfirmationEmailConfigResult {
  return validateConfirmationEmailConfig({
    appEnv: rawEnv.APP_ENV,
    resendApiKey: rawEnv.RESEND_API_KEY,
    emailFrom: rawEnv.OAK_EMAIL_FROM,
    appUrl: rawEnv.NEXT_PUBLIC_APP_URL,
    isAllowedSyntheticEmail,
  });
}
