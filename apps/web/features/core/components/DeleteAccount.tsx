"use client";

import { useEffect, useId, useRef, useState } from "react";
import { deleteMyAccount } from "@/features/core/backend";
import { matchesConfirmWord } from "@/features/core/lib/consent";
import type { DeleteAccountError } from "@/features/core/queries/account";
import { useMessages } from "@/lib/i18n/use-locale";

const TOUCH = "min-h-11";

/**
 * "Șterge-mi contul" in two steps: the button, then typing the word. `onDeleting` tells the page
 * that the session is about to disappear on purpose, so it does not send the user to /login.
 */
export function DeleteAccount({
  onDeleting,
  onDeleted,
}: {
  onDeleting: (deleting: boolean) => void;
  onDeleted: () => void;
}) {
  const t = useMessages();
  const a = t.core.account;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<DeleteAccountError | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const confirmed = matchesConfirmWord(typed, a.confirmWord);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  async function remove() {
    setPending(true);
    setError(null);
    onDeleting(true);
    const result = await deleteMyAccount().catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    if (result.ok) {
      onDeleted(); // stays pending until the page changes
      return;
    }
    setPending(false);
    setError(result.error);
    onDeleting(false);
  }

  return (
    <section aria-labelledby={`${id}-title`} className="panel space-y-4 border-busy/40 px-4 py-4">
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="font-semibold">
          {a.deleteTitle}
        </h2>
        <p className="text-sm text-fg-muted">{a.deleteIntro}</p>
      </div>

      {!open && (
        <button type="button" onClick={() => setOpen(true)} className={`btn-secondary ${TOUCH}`}>
          {a.deleteStart}
        </button>
      )}

      {open && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmed && !pending) void remove();
          }}
          className="space-y-4"
        >
          <div className="space-y-2 text-sm text-fg-muted">
            <p>{a.deletedItems}</p>
            <p>{a.keptItems}</p>
          </div>
          <label className="block space-y-1.5">
            <span className="field-label">{a.confirmLabel(a.confirmWord)}</span>
            <input
              ref={inputRef}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={typed}
              disabled={pending}
              onChange={(event) => setTyped(event.target.value)}
              className={`field ${TOUCH} max-w-xs`}
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={!confirmed || pending}
              className={`btn border border-busy/60 text-busy hover:bg-busy/10 ${TOUCH}`}
            >
              {pending ? a.deleting : a.confirm}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setOpen(false);
                setTyped("");
                setError(null);
              }}
              className={`btn-secondary ${TOUCH}`}
            >
              {a.cancel}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="error-text">
          {a.errors[error]}
        </p>
      )}
    </section>
  );
}
