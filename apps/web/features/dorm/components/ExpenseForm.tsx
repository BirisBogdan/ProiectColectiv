"use client";

import { useEffect, useId, useRef, useState } from "react";
import { addExpense } from "@/features/dorm/backend";
import { parseLei } from "@/features/dorm/lib/money";
import { bucharestDate, isIsoDate } from "@/features/dorm/lib/time";
import type { AddExpenseError, NewExpense, RoomBalance } from "@/features/dorm/types";
import { useMessages } from "@/lib/i18n/use-locale";

export interface ExpenseFormValues {
  amount: string;
  description: string;
  spentOn: string;
  paidBy: string;
  splitBetween: string[];
}

export type ExpenseFieldError = "amount" | "description" | "date" | "split";

/** The checks add_expense makes, so most mistakes are caught before sending. */
export function validateExpense(
  values: ExpenseFormValues,
  today: string,
): { ok: true; expense: NewExpense } | { ok: false; errors: ExpenseFieldError[] } {
  const errors: ExpenseFieldError[] = [];
  const amountCents = parseLei(values.amount);
  const description = values.description.trim();
  if (amountCents === null) errors.push("amount");
  if (description.length < 2 || description.length > 120) errors.push("description");
  if (!isIsoDate(values.spentOn) || values.spentOn > today) errors.push("date");
  if (values.splitBetween.length === 0) errors.push("split");
  if (errors.length > 0 || amountCents === null) return { ok: false, errors };
  return {
    ok: true,
    expense: {
      amountCents,
      description,
      spentOn: values.spentOn,
      paidBy: values.paidBy,
      splitBetween: values.splitBetween,
    },
  };
}

const TOUCH = "min-h-11";

const FIELD_OF: Record<keyof ExpenseFormValues, ExpenseFieldError | null> = {
  amount: "amount",
  description: "description",
  spentOn: "date",
  paidBy: null,
  splitBetween: "split",
};

export function ExpenseForm({
  roommates,
  onAdded,
  onCancel,
}: {
  /** The people who live in the room now; the first with isMe is the default payer. */
  roommates: RoomBalance[];
  onAdded: () => void;
  onCancel: () => void;
}) {
  const t = useMessages();
  const f = t.dorm.expenses.form;
  const id = useId();
  const today = bucharestDate(new Date());
  const me = roommates.find((mate) => mate.isMe);
  const [values, setValues] = useState<ExpenseFormValues>({
    amount: "",
    description: "",
    spentOn: today,
    paidBy: me?.userId ?? roommates[0]?.userId ?? "",
    splitBetween: roommates.map((mate) => mate.userId),
  });
  const [errors, setErrors] = useState<ExpenseFieldError[]>([]);
  const [serverError, setServerError] = useState<AddExpenseError | null>(null);
  const [pending, setPending] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    amountRef.current?.focus();
  }, []);

  function set<K extends keyof ExpenseFormValues>(key: K, value: ExpenseFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    // An error stays only until its field is edited.
    setErrors((current) => current.filter((field) => field !== FIELD_OF[key]));
  }

  function toggle(userId: string, checked: boolean) {
    set(
      "splitBetween",
      checked
        ? [...values.splitBetween, userId]
        : values.splitBetween.filter((candidate) => candidate !== userId),
    );
  }

  async function submit() {
    const result = validateExpense(values, today);
    setServerError(null);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    setPending(true);
    const saved = await addExpense(result.expense).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setPending(false);
    if (saved.ok) onAdded();
    else setServerError(saved.error);
  }

  const has = (field: ExpenseFieldError) => errors.includes(field);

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

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="field-label">{f.amount}</span>
          <input
            ref={amountRef}
            inputMode="decimal"
            autoComplete="off"
            value={values.amount}
            placeholder={f.amountPlaceholder}
            onChange={(event) => set("amount", event.target.value)}
            aria-invalid={has("amount")}
            aria-describedby={has("amount") ? `${id}-amount` : undefined}
            className="field"
          />
          {has("amount") && (
            <span id={`${id}-amount`} className="error-text block">
              {f.errors.amount}
            </span>
          )}
        </label>

        <label className="block space-y-1.5">
          <span className="field-label">{f.date}</span>
          <input
            type="date"
            value={values.spentOn}
            max={today}
            onChange={(event) => set("spentOn", event.target.value)}
            aria-invalid={has("date")}
            aria-describedby={has("date") ? `${id}-date` : undefined}
            className="field"
          />
          {has("date") && (
            <span id={`${id}-date`} className="error-text block">
              {f.errors.date}
            </span>
          )}
        </label>
      </div>

      <label className="block space-y-1.5">
        <span className="field-label">{f.description}</span>
        <input
          value={values.description}
          maxLength={120}
          placeholder={f.descriptionPlaceholder}
          onChange={(event) => set("description", event.target.value)}
          aria-invalid={has("description")}
          aria-describedby={has("description") ? `${id}-description` : undefined}
          className="field"
        />
        {has("description") && (
          <span id={`${id}-description`} className="error-text block">
            {f.errors.description}
          </span>
        )}
      </label>

      <label className="block space-y-1.5">
        <span className="field-label">{f.paidBy}</span>
        <select
          value={values.paidBy}
          onChange={(event) => set("paidBy", event.target.value)}
          className="field"
        >
          {roommates.map((mate) => (
            <option key={mate.userId} value={mate.userId}>
              {mate.isMe ? t.dorm.expenses.me(mate.displayName) : mate.displayName}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="space-y-1.5" aria-describedby={`${id}-split-hint`}>
        <legend className="field-label mb-1.5">{f.split}</legend>
        <div className="flex flex-wrap gap-2">
          {roommates.map((mate) => (
            <label
              key={mate.userId}
              className={`flex ${TOUCH} cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-sm has-checked:border-fg-subtle has-checked:bg-surface-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg`}
            >
              <input
                type="checkbox"
                checked={values.splitBetween.includes(mate.userId)}
                onChange={(event) => toggle(mate.userId, event.target.checked)}
                className="accent-fg"
              />
              {mate.isMe ? t.dorm.expenses.me(mate.displayName) : mate.displayName}
            </label>
          ))}
        </div>
        <p id={`${id}-split-hint`} className="text-xs text-fg-subtle">
          {f.splitHint}
        </p>
        {has("split") && <p className="error-text">{f.errors.split}</p>}
      </fieldset>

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
