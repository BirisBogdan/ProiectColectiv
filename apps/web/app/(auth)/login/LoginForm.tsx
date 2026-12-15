"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { LanguageSwitcher } from "@/components/ui/LanguageSwitcher";
import { DEMO_OTP, IS_DEMO, sendCode, verifyCode } from "@/features/dorm/backend";
import {
  ADMIN_AFTER_LOGIN,
  isSignInEmail,
  normalizeOtp,
  safeNextPath,
} from "@/features/dorm/lib/auth";
import { useSession } from "@/features/dorm/use-session";
import { getMyAdminFaculties } from "@/features/rooms/request-source";
import { useMessages } from "@/lib/i18n/use-locale";

type Step = "email" | "code";
type ErrorKey = "notStudent" | "failed" | "wrongCode" | "linkFailed";

// At least 44px high, so they are easy to hit on a phone.
const TOUCH = "min-h-11";

export function LoginForm() {
  const t = useMessages();
  const router = useRouter();
  const searchParams = useSearchParams();
  const askedNext = searchParams.get("next");
  const next = safeNextPath(askedNext);
  const session = useSession();
  const id = useId();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(
    searchParams.get("error") === "link" ? "linkFailed" : null,
  );
  const codeRef = useRef<HTMLInputElement>(null);

  // Already signed in (or just signed in): straight to where the user was going. Without a
  // `next`, a faculty_admin goes to the request queue instead of /dorm (TODO-75).
  useEffect(() => {
    if (!session) return;
    if (askedNext) {
      router.replace(next);
      return;
    }
    let live = true;
    void getMyAdminFaculties()
      .catch(() => [])
      .then((faculties) => {
        if (live) router.replace(faculties.length > 0 ? ADMIN_AFTER_LOGIN : next);
      });
    return () => {
      live = false;
    };
  }, [session, askedNext, next, router]);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  async function requestCode() {
    if (!isSignInEmail(email)) {
      setError("notStudent");
      return;
    }
    setPending(true);
    setError(null);
    const result = await sendCode(email, next);
    setPending(false);
    if (result.ok) {
      setStep("code");
      setCode("");
    } else {
      setError(result.error === "not_student_email" ? "notStudent" : "failed");
    }
  }

  async function signIn() {
    setPending(true);
    setError(null);
    const result = await verifyCode(email, code);
    setPending(false);
    if (!result.ok) setError(result.error === "invalid_code" ? "wrongCode" : "failed");
    // On success the session changes and the effect above redirects.
  }

  return (
    <div className="w-full max-w-sm space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 rounded-sm text-sm font-semibold">
          <span
            aria-hidden
            className="grid size-6 place-items-center rounded-md bg-fg text-[11px] font-bold text-canvas"
          >
            U
          </span>
          UBB Campus
        </Link>
        <LanguageSwitcher />
      </div>

      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t.auth.title}</h1>
        <p className="text-sm text-fg-muted">
          {step === "email" ? t.auth.intro : t.auth.codeSent(email.trim())}
        </p>
      </div>

      {step === "email" ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void requestCode();
          }}
          className="space-y-4"
        >
          <label className="block space-y-1.5">
            <span className="field-label">{t.auth.email}</span>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              placeholder={t.auth.emailPlaceholder}
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
              aria-invalid={error !== null}
              aria-describedby={error ? `${id}-error` : undefined}
              className={`field ${TOUCH}`}
            />
          </label>
          <button
            type="submit"
            disabled={pending || !email.trim()}
            className={`btn-primary w-full ${TOUCH}`}
          >
            {pending ? t.auth.sending : t.auth.sendCode}
          </button>
        </form>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void signIn();
          }}
          className="space-y-4"
        >
          <label className="block space-y-1.5">
            <span className="field-label">{t.auth.code}</span>
            <input
              ref={codeRef}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={7}
              value={code}
              onChange={(event) => {
                setCode(normalizeOtp(event.target.value));
                setError(null);
              }}
              aria-invalid={error !== null}
              aria-describedby={error ? `${id}-error` : undefined}
              className={`field ${TOUCH} text-center font-mono text-lg tracking-[0.4em]`}
            />
          </label>
          <button
            type="submit"
            disabled={pending || code.length !== 6}
            className={`btn-primary w-full ${TOUCH}`}
          >
            {pending ? t.auth.verifying : t.auth.verify}
          </button>
          <div className="flex flex-wrap justify-between gap-3 text-sm">
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setError(null);
              }}
              className="link"
            >
              {t.auth.otherEmail}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void requestCode()}
              className="link"
            >
              {t.auth.resend}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p id={`${id}-error`} role="alert" className="error-text">
          {t.auth[error]}
        </p>
      )}
      {IS_DEMO && <p className="note">{t.auth.demoHint(DEMO_OTP)}</p>}
    </div>
  );
}
