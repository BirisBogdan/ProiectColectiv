"use client";

import { useId, useState } from "react";
import { IS_DEMO, redeemInvite } from "@/features/dorm/backend";
import type { RedeemError } from "@/features/dorm/mock/types";
import type { Messages } from "@/lib/i18n/messages";
import { useMessages } from "@/lib/i18n/use-locale";

/**
 * Codes are 8 capital letters and digits, but people type them as "demo 2026" or
 * "demo-2026", or paste them with spaces: keep letters and digits, in capitals.
 */
export function normalizeInviteCode(raw: string): string {
  return raw.replace(/[^0-9a-z]/gi, "").toUpperCase();
}

export function redeemErrorMessage(error: RedeemError, t: Messages): string {
  return t.dorm.home.errors[error];
}

const TOUCH = "min-h-11";

export function JoinWithCode({ onJoined }: { onJoined: () => void }) {
  const t = useMessages();
  const id = useId();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<RedeemError | null>(null);
  const normalized = normalizeInviteCode(code);

  async function join() {
    if (!normalized) return;
    setPending(true);
    setError(null);
    const result = await redeemInvite(normalized).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setPending(false);
    if (result.ok) onJoined();
    else setError(result.error);
  }

  return (
    <section className="panel space-y-4 px-4 py-5 sm:px-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.home.joinTitle}</h1>
        <p className="text-sm text-fg-muted">{t.dorm.home.joinIntro}</p>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void join();
        }}
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <label className="block flex-1 space-y-1.5">
          <span className="field-label">{t.dorm.home.code}</span>
          <input
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setError(null);
            }}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-error` : undefined}
            className={`field ${TOUCH} font-mono uppercase tracking-widest`}
          />
        </label>
        <button type="submit" disabled={!normalized || pending} className={`btn-primary ${TOUCH}`}>
          {pending ? t.dorm.home.joining : t.dorm.home.join}
        </button>
      </form>
      {error && (
        <p id={`${id}-error`} role="alert" className="error-text">
          {redeemErrorMessage(error, t)}
        </p>
      )}
      {IS_DEMO && <p className="note">{t.dorm.home.demoCodes}</p>}
    </section>
  );
}
