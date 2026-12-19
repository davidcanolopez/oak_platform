import {
  type ActorContext,
  assertAdminMfaActor,
  assertAuthenticatedActor,
  assertNonAdminActor,
  assertRecentReauth,
  type AuthenticatedActorContext,
  DEFAULT_RECENT_REAUTH_WINDOW_MINUTES,
} from "../domain/actor";
import { getCurrentActorSession, type GetCurrentSessionDependencies } from "./get-current-session";

export async function requireActor(
  deps: GetCurrentSessionDependencies,
): Promise<AuthenticatedActorContext> {
  const actor = await getCurrentActorSession(deps);
  return assertAuthenticatedActor(actor);
}

export async function requireNonAdminActor(
  deps: GetCurrentSessionDependencies,
): Promise<AuthenticatedActorContext> {
  const actor = await getCurrentActorSession(deps);
  return assertNonAdminActor(actor);
}

export async function requireAdminMfaActor(
  deps: GetCurrentSessionDependencies,
): Promise<AuthenticatedActorContext> {
  const actor = await getCurrentActorSession(deps);
  return assertAdminMfaActor(actor);
}

export function requireRecentReauth(
  actor: ActorContext,
  maxAgeMinutes: number = DEFAULT_RECENT_REAUTH_WINDOW_MINUTES,
  nowUtc: Date = new Date(),
): AuthenticatedActorContext {
  return assertRecentReauth(actor, maxAgeMinutes, nowUtc);
}
