"use client";

import { useEffect, useId, useRef, useState } from "react";
import { askToBorrow } from "@/features/dorm/backend";
import { bucharestDate, bucharestToUtc, isIsoDate } from "@/features/dorm/lib/time";
import type { AskToBorrowError, NewLoanRequest } from "@/features/dorm/types";
import { useMessages } from "@/lib/i18n/use-locale";

// Same limits as ask_to_borrow (TODO-50).
export const ITEM_MIN = 2;
export const ITEM_MAX = 80;
export const NOTE_MAX = 300;

export interface LoanFormValues {
  item: string;
  note: string;
  /** "YYYY-MM-DD" or "" for no date. */
  neededUntil: string;
}

export type LoanFieldError = "item" | "note" | "neededUntil";

/**
 * The checks ask_to_borrow makes. A date means "until the end of that day" in Bucharest, so
 * today is still allowed.
 */
export function validateLoanRequest(
  values: LoanFormValues,
  today: string,
): { ok: true; request: NewLoanRequest } | { ok: false; errors: LoanFieldError[] } {
  const errors: LoanFieldError[] = [];
  const item = values.item.trim();
  const note = values.note.trim();
  if (item.length < ITEM_MIN || item.length > ITEM_MAX) errors.push("item");
  if (note.length > NOTE_MAX) errors.push("note");
  if (values.neededUntil && (!isIsoDate(values.neededUntil) || values.neededUntil < today)) {
    errors.push("neededUntil");
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    request: {
      item,
      note: note || null,
      neededUntil: values.neededUntil
        ? bucharestToUtc(values.neededUntil, "23:59").toISOString()
        : null,
    },
  };
}

const TOUCH = "min-h-11";

const FIELD_OF: Record<keyof LoanFormValues, LoanFieldError> = {
  item: "item",
  note: "note",
  neededUntil: "neededUntil",
};

export function LoanRequestForm({
  onSent,
  onCancel,
}: {
  onSent: () => void;
  onCancel: () => void;
}) {
  const t = useMessages();
  const f = t.dorm.loans.form;
  const id = useId();
  const today = bucharestDate(new Date());
  const [values, setValues] = useState<LoanFormValues>({ item: "", note: "", neededUntil: "" });
  const [errors, setErrors] = useState<LoanFieldError[]>([]);
  const [serverError, setServerError] = useState<AskToBorrowError | null>(null);
  const [pending, setPending] = useState(false);
  const itemRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    itemRef.current?.focus();
  }, []);

  function set<K extends keyof LoanFormValues>(key: K, value: LoanFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => current.filter((field) => field !== FIELD_OF[key]));
  }

  async function submit() {
    const result = validateLoanRequest(values, today);
    setServerError(null);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setPending(true);
    const sent = await askToBorrow(result.request).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setPending(false);
    if (sent.ok) onSent();
    else setServerError(sent.error);
  }

  const has = (field: LoanFieldError) => errors.includes(field);
  const noteLength = values.note.trim().length;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="panel space-y-4 px-4 py-4"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`} className="font-semibold">
        {f.title}
      </h2>

      <label className="block space-y-1.5">
        <span className="field-label">{f.item}</span>
        <input
          ref={itemRef}
          value={values.item}
          maxLength={ITEM_MAX}
          placeholder={f.itemPlaceholder}
          onChange={(event) => set("item", event.target.value)}
          aria-invalid={has("item")}
          aria-describedby={has("item") ? `${id}-item` : undefined}
          className="field"
        />
        {has("item") && (
          <span id={`${id}-item`} className="error-text block">
            {f.errors.item}
          </span>
        )}
      </label>

      <label className="block space-y-1.5">
        <span className="field-label">{f.note}</span>
        <textarea
          value={values.note}
          rows={2}
          placeholder={f.notePlaceholder}
          onChange={(event) => set("note", event.target.value)}
          aria-invalid={has("note")}
          aria-describedby={`${id}-note`}
          className="field h-auto py-2"
        />
        <span
          id={`${id}-note`}
          className={`block text-xs tabular-nums ${noteLength > NOTE_MAX ? "text-busy" : "text-fg-subtle"}`}
        >
          {noteLength > NOTE_MAX || has("note") ? f.errors.note : f.count(noteLength, NOTE_MAX)}
        </span>
      </label>

      <label className="block space-y-1.5">
        <span className="field-label">{f.neededUntil}</span>
        <input
          type="date"
          value={values.neededUntil}
          min={today}
          onChange={(event) => set("neededUntil", event.target.value)}
          aria-invalid={has("neededUntil")}
          aria-describedby={has("neededUntil") ? `${id}-until` : undefined}
          className="field"
        />
        {has("neededUntil") && (
          <span id={`${id}-until`} className="error-text block">
            {f.errors.neededUntil}
          </span>
        )}
      </label>

      <p className="text-xs text-fg-subtle">{f.hint}</p>

      {serverError && (
        <p role="alert" className="error-text">
          {f.errors[serverError]}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={`btn-primary ${TOUCH}`}>
          {pending ? f.submitting : f.submit}
        </button>
        <button type="button" onClick={onCancel} className={`btn-secondary ${TOUCH}`}>
          {f.cancel}
        </button>
      </div>
    </form>
  );
}
