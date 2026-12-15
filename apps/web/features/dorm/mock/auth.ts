// Mock of the Supabase email OTP sign-in (TODO-41). With the backend, sendCode becomes
// supabase.auth.signInWithOtp and verifyCode supabase.auth.verifyOtp; the signatures stay.

import { DEMO_STAFF_ALLOWLIST, isStudentEmail } from "../lib/auth";
import { latency, readSession, writeSession } from "./store";
import type { QueryResult, SendCodeError, Session, VerifyCodeError } from "./types";

/** The code every demo sign-in accepts. Locally, Supabase shows the real one in Mailpit. */
export const DEMO_OTP = "123456";

/** The demo hook: a student address, or a staff address on the demo list (TODO-68). */
function mayHaveAccount(email: string): boolean {
  return isStudentEmail(email) || DEMO_STAFF_ALLOWLIST.includes(email.trim().toLowerCase());
}

export function getSession(): Session | null {
  return readSession();
}

export async function sendCode(email: string): Promise<QueryResult<null, SendCodeError>> {
  await latency();
  if (!mayHaveAccount(email)) return { ok: false, error: "not_student_email" };
  return { ok: true, data: null };
}

export async function verifyCode(
  email: string,
  code: string,
): Promise<QueryResult<Session, VerifyCodeError>> {
  await latency();
  if (!mayHaveAccount(email) || code !== DEMO_OTP) return { ok: false, error: "invalid_code" };
  const normalized = email.trim().toLowerCase();
  const session = { email: normalized, displayName: normalized.split("@")[0] };
  writeSession(session);
  return { ok: true, data: session };
}

export async function signOut(): Promise<void> {
  writeSession(null);
}
