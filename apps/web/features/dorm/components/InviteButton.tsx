"use client";

import { useState } from "react";
import { createInvite } from "@/features/dorm/backend";
import { formatDateTime } from "@/features/dorm/lib/time";
import type { CreateInviteError, DormInvite } from "@/features/dorm/mock/types";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

const TOUCH = "min-h-11";

/** "Invită un coleg": creates a code for the user's room and shows it, ready to copy. */
export function InviteButton() {
  const t = useMessages();
  const locale = useLocale();
  const [invite, setInvite] = useState<DormInvite | null>(null);
  const [error, setError] = useState<CreateInviteError | null>(null);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);

  async function create() {
    setPending(true);
    setError(null);
    const result = await createInvite().catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setPending(false);
    if (result.ok) setInvite(result.data);
    else setError(result.error);
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the code is on screen, big enough to copy by hand.
    }
  }

  if (invite) {
    return (
      <div className="panel space-y-3 px-4 py-4">
        <p className="field-label">{t.dorm.home.inviteCode}</p>
        <div className="flex flex-wrap items-center gap-3">
          <output
            aria-live="polite"
            className="font-mono text-3xl font-semibold tracking-[0.2em] break-all select-all"
          >
            {invite.code}
          </output>
          <button
            type="button"
            onClick={() => void copy(invite.code)}
            className={`btn-secondary ${TOUCH}`}
          >
            {copied ? t.dorm.home.copied : t.dorm.home.copy}
          </button>
        </div>
        <p className="note">
          {t.dorm.home.inviteExpires(formatDateTime(invite.expiresAt, locale))}{" "}
          {t.dorm.home.inviteUses(invite.maxUses - invite.uses)}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => void create()}
        className={`btn-secondary ${TOUCH}`}
      >
        {pending ? t.dorm.home.inviting : t.dorm.home.invite}
      </button>
      {error && (
        <p role="alert" className="error-text">
          {error === "room_full" ? t.dorm.home.inviteFull : t.dorm.home.inviteFailed}
        </p>
      )}
    </div>
  );
}
