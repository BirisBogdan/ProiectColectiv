// Demo version of ../queries/consents.ts, so the consent page works without Supabase. Accepted
// versions are kept per demo account in localStorage, next to the dorm demo data.

import { latency, readSession } from "@/features/dorm/mock/store";
import type { AcceptConsentError, ConsentResult, ConsentStatus } from "../queries/consents";

/** Same as current_policy_version() in the database and docs/privacy-policy.md. */
export const DEMO_POLICY_VERSION = "2026-12";

const KEY = "ubb.demo.consents";

type Accepted = Record<string, { version: string; acceptedAt: string }>;

function readAccepted(): Accepted {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Accepted) : {};
  } catch {
    return {}; // storage blocked or broken: nobody has accepted
  }
}

function writeAccepted(accepted: Accepted): void {
  window.localStorage.setItem(KEY, JSON.stringify(accepted));
}

export async function getConsentStatus(): Promise<ConsentStatus | null> {
  await latency(100);
  const session = readSession();
  if (!session) return null;
  const row = readAccepted()[session.email];
  const acceptedAt = row?.version === DEMO_POLICY_VERSION ? row.acceptedAt : null;
  return { currentVersion: DEMO_POLICY_VERSION, acceptedAt, accepted: acceptedAt !== null };
}

export async function acceptConsent(
  version: string,
  now = new Date(),
): Promise<ConsentResult<{ acceptedAt: string }, AcceptConsentError>> {
  await latency();
  const session = readSession();
  if (!session) return { ok: false, error: "not_signed_in" };
  if (version !== DEMO_POLICY_VERSION) return { ok: false, error: "invalid_version" };
  const accepted = readAccepted();
  const previous = accepted[session.email];
  if (previous?.version === version) {
    return { ok: true, data: { acceptedAt: previous.acceptedAt } };
  }
  const acceptedAt = now.toISOString();
  writeAccepted({ ...accepted, [session.email]: { version, acceptedAt } });
  return { ok: true, data: { acceptedAt } };
}

/** For deleteMyAccount: the consent goes with the account. */
export function forgetConsent(email: string): void {
  const accepted = readAccepted();
  delete accepted[email];
  writeAccepted(accepted);
}
