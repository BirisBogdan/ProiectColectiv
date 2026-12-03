// Mock of the Supabase email OTP sign-in (TODO-41). With the backend, sendCode becomes
// supabase.auth.signInWithOtp and verifyCode supabase.auth.verifyOtp; the signatures stay.

import { isStudentEmail } from "../lib/auth";
import { latency, readSession, writeSession } from "./store";
import type { QueryResult, SendCodeError, Session, VerifyCodeError } from "./types";

/** The code every demo sign-in accepts. Locally, Supabase shows the real one in Mailpit. */
export const DEMO_OTP = "123456";

export function getSession(): Session | null {
  return readSession();
}

export async function sendCode(email: string): Promise<QueryResult<null, SendCodeError>> {
  await latency();
  if (!isStudentEmail(email)) return { ok: false, error: "not_student_email" };
  return { ok: true, data: null };
}

export async function verifyCode(
  email: string,
  code: string,
): Promise<QueryResult<Session, VerifyCodeError>> {
  await latency();
  if (!isStudentEmail(email) || code !== DEMO_OTP) return { ok: false, error: "invalid_code" };
  const normalized = email.trim().toLowerCase();
  const session = { email: normalized, displayName: normalized.split("@")[0] };
  writeSession(session);
  return { ok: true, data: session };
}

export async function signOut(): Promise<void> {
  writeSession(null);
}
