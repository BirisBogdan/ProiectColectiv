import type { AuthError, User } from "@supabase/supabase-js";
import { createBrowserSupabase, type SessionBrowserSupabase } from "@/lib/supabase/client";
import { isStudentEmail } from "../lib/auth";
import type { QueryResult, SendCodeError, Session, VerifyCodeError } from "../mock/types";

// TODO-51: the pages' sign-in on Supabase Auth, with the same signatures as ../mock/auth.ts.
// sendCode is signInWithOtp (the email holds the 6-digit code and the magic link, which lands
// on app/(auth)/auth/callback), verifyCode is verifyOtp. The @stud.ubbcluj.ro rule is the
// before-user-created hook (CLAUDE.md §3.1); isStudentEmail here only saves a round trip.
//
// The session store: the session client keeps the session in cookies, so proxy.ts and the
// callback see it too. Here we keep a copy for useSyncExternalStore, filled by
// onAuthStateChange. Until Supabase answers, readSession() is undefined ("not known yet"),
// so a signed-in user is not sent to /login for the moment after a refresh.

type SessionState = Session | null | undefined;

let current: SessionState = undefined;
let started = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setSession(next: SessionState) {
  if (
    next === current ||
    (next && current && next.email === current.email && next.displayName === current.displayName)
  ) {
    return;
  }
  current = next;
  emit();
}

/** The display name the trigger of TODO-41 gives a new profile: the part before "@". */
export function defaultDisplayName(email: string): string {
  return email.split("@")[0] ?? email;
}

/** Session for the pages from a Supabase user; null when there is no user or no email. */
export function sessionFromUser(
  user: User | null | undefined,
  displayName?: string | null,
): Session | null {
  const email = user?.email?.trim().toLowerCase();
  if (!email) return null;
  return { email, displayName: displayName?.trim() || defaultDisplayName(email) };
}

async function readDisplayName(supabase: SessionBrowserSupabase, userId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", userId)
    .maybeSingle();
  return data?.display_name ?? null;
}

function start(supabase: SessionBrowserSupabase = createBrowserSupabase()) {
  if (started) return;
  started = true;
  // Fires INITIAL_SESSION right away with the stored session (or null), then on every
  // sign-in, sign-out and refresh, also when another tab signs out.
  supabase.auth.onAuthStateChange((_event, authSession) => {
    const user = authSession?.user ?? null;
    setSession(sessionFromUser(user));
    // The callback must not await Supabase calls (it would deadlock the auth lock), so the
    // profile name is read afterwards and replaces the email prefix if it differs.
    if (user) {
      setTimeout(() => {
        void readDisplayName(supabase, user.id).then((name) => {
          if (current?.email === user.email?.toLowerCase()) setSession(sessionFromUser(user, name));
        });
      }, 0);
    }
  });
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

export function readSession(): SessionState {
  return current;
}

export function getSession(): Session | null {
  return current ?? null;
}

/** Supabase's error for an expired or wrong code; anything else is "failed". */
export function verifyErrorKey(error: {
  code?: AuthError["code"] | string;
  status?: number;
}): VerifyCodeError {
  if (error.code === "otp_expired" || error.code === "otp_disabled") return "invalid_code";
  if (error.status === 401 || error.status === 403) return "invalid_code";
  return "failed";
}

/** The hook of TODO-41 refuses other domains with 403 (or a hook error code). */
export function sendErrorKey(error: {
  code?: AuthError["code"] | string;
  status?: number;
}): SendCodeError {
  if (error.status === 403 || error.code === "hook_payload_invalid_content_type") {
    return "not_student_email";
  }
  return "failed";
}

export async function sendCode(
  email: string,
  next = "/dorm",
  client?: SessionBrowserSupabase,
): Promise<QueryResult<null, SendCodeError>> {
  if (!isStudentEmail(email)) return { ok: false, error: "not_student_email" };
  const supabase = client ?? createBrowserSupabase();
  const callback = new URL("/auth/callback", window.location.origin);
  callback.searchParams.set("next", next);
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: { shouldCreateUser: true, emailRedirectTo: callback.toString() },
  });
  if (error) return { ok: false, error: sendErrorKey(error) };
  return { ok: true, data: null };
}

export async function verifyCode(
  email: string,
  code: string,
  client?: SessionBrowserSupabase,
): Promise<QueryResult<Session, VerifyCodeError>> {
  if (!isStudentEmail(email) || !/^\d{6}$/.test(code)) return { ok: false, error: "invalid_code" };
  const supabase = client ?? createBrowserSupabase();
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code,
    type: "email",
  });
  if (error) return { ok: false, error: verifyErrorKey(error) };
  const session = sessionFromUser(data.user);
  if (!session) return { ok: false, error: "failed" };
  start(supabase);
  setSession(session);
  return { ok: true, data: session };
}

export async function signOut(supabase: SessionBrowserSupabase = createBrowserSupabase()) {
  // Local scope: only this browser, like the demo. onAuthStateChange then sets null.
  await supabase.auth.signOut({ scope: "local" });
  setSession(null);
}
