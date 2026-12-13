"use client";

import Link from "next/link";
import { useState } from "react";
import { acceptConsent } from "@/features/core/backend";
import { useMessages } from "@/lib/i18n/use-locale";

type Problem = "changed" | "failed";

/**
 * The short text, the link to the full policy, the box (never ticked in advance: GDPR wants a
 * clear action) and "Accept". `version` is what the page shows; the database refuses any other.
 */
export function ConsentForm({
  version,
  onAccepted,
  onVersionChanged,
  onSignedOut,
}: {
  version: string;
  onAccepted: () => void;
  onVersionChanged: () => void;
  onSignedOut: () => void;
}) {
  const t = useMessages();
  const c = t.core.consent;
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function accept() {
    setPending(true);
    setProblem(null);
    const result = await acceptConsent(version).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    if (result.ok) {
      onAccepted(); // stays pending until the page changes
      return;
    }
    setPending(false);
    if (result.error === "not_signed_in") {
      onSignedOut();
    } else if (result.error === "invalid_version") {
      setAgreed(false);
      setProblem("changed");
      onVersionChanged();
    } else {
      setProblem("failed");
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (agreed) void accept();
      }}
      className="space-y-5"
    >
      <div className="panel space-y-4 px-4 py-4">
        <ul className="list-disc space-y-2 pl-5 text-sm text-fg-muted">
          {c.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
          <Link href="/privacy" target="_blank" className="link">
            {t.core.policyLink}
          </Link>
          <span className="note">{c.version(version)}</span>
        </p>
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(event) => {
            setAgreed(event.target.checked);
            setProblem(null);
          }}
          className="size-5 shrink-0 accent-fg"
        />
        {c.checkbox}
      </label>

      {problem && (
        <p role="alert" className="error-text">
          {c[problem]}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="submit" disabled={!agreed || pending} className="btn-primary min-h-11">
          {pending ? c.accepting : c.accept}
        </button>
        <Link href="/rooms" className="link text-sm">
          {c.decline}
        </Link>
      </div>
      <p className="note">{c.declineNote}</p>
    </form>
  );
}
