"use client";

import { useId, useState } from "react";
import { countFutureBookings, reportMachineIssue, setMachineStatus } from "@/features/dorm/backend";
import {
  MACHINE_ISSUE_KINDS,
  type LaundryMachineDay,
  type MachineIssueError,
  type MachineIssueKind,
} from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

const TOUCH = "min-h-11";
export const ISSUE_NOTE_MAX = 300; // laundry_machine_issues.note check in TODO-45

type AdminStep =
  | { step: "idle" }
  | { step: "counting" }
  | { step: "confirm"; target: "out_of_order" | "working"; count: number }
  | { step: "saving"; target: "out_of_order" | "working"; count: number };

/** Warning badges, "Semnalează o problemă" and, for the dorm_admin, the status switch. */
export function MachineStatus({
  day,
  isDormAdmin,
  onChanged,
}: {
  day: LaundryMachineDay;
  isDormAdmin: boolean;
  onChanged: () => void;
}) {
  const t = useMessages();
  const formId = useId();
  const { machine, possiblyBroken } = day;
  const outOfOrder = machine.status !== "working";
  const [reporting, setReporting] = useState(false);
  const [kind, setKind] = useState<MachineIssueKind | null>(null);
  const [note, setNote] = useState("");
  const [issuePending, setIssuePending] = useState(false);
  const [issueOutcome, setIssueOutcome] = useState<"sent" | MachineIssueError | null>(null);
  const [admin, setAdmin] = useState<AdminStep>({ step: "idle" });
  const [adminFailed, setAdminFailed] = useState(false);

  async function sendIssue() {
    if (!kind) return;
    setIssuePending(true);
    const result = await reportMachineIssue(machine.id, kind, note).catch(() => ({
      ok: false as const,
      error: "failed" as const,
    }));
    setIssuePending(false);
    setIssueOutcome(result.ok ? "sent" : result.error);
    if (result.ok) {
      setReporting(false);
      setKind(null);
      setNote("");
      onChanged();
    }
  }

  async function startAdmin(target: "out_of_order" | "working") {
    setAdminFailed(false);
    if (target === "working") {
      setAdmin({ step: "confirm", target, count: 0 });
      return;
    }
    setAdmin({ step: "counting" });
    const count = await countFutureBookings(machine.id).catch(() => null);
    if (count === null) {
      setAdmin({ step: "idle" });
      setAdminFailed(true);
    } else {
      setAdmin({ step: "confirm", target, count });
    }
  }

  async function confirmAdmin() {
    if (admin.step !== "confirm") return;
    setAdmin({ ...admin, step: "saving" });
    const result = await setMachineStatus(machine.id, admin.target).catch(() => ({
      ok: false as const,
    }));
    setAdmin({ step: "idle" });
    if (result.ok) onChanged();
    else setAdminFailed(true);
  }

  const noteTooLong = note.trim().length > ISSUE_NOTE_MAX;

  return (
    <div className="space-y-2">
      {outOfOrder && (
        <p className="space-y-0.5">
          <span className="inline-flex rounded-md bg-busy/15 px-2 py-0.5 text-xs font-semibold text-busy">
            {t.dorm.laundry.outOfOrder}
          </span>
          <span className="block note">{t.dorm.laundry.outOfOrderNote}</span>
        </p>
      )}
      {!outOfOrder && possiblyBroken && (
        <p className="space-y-0.5">
          <span className="inline-flex rounded-md bg-amber-400/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
            ⚠ {t.dorm.laundry.possiblyBroken}
          </span>
          <span className="block note">{t.dorm.laundry.possiblyBrokenNote}</span>
        </p>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {!reporting && (
          <button
            type="button"
            aria-expanded={false}
            aria-controls={formId}
            onClick={() => {
              setReporting(true);
              setIssueOutcome(null);
            }}
            className="link text-xs"
          >
            {t.dorm.laundry.issue.open}
          </button>
        )}
        {isDormAdmin && admin.step === "idle" && (
          <button
            type="button"
            onClick={() => void startAdmin(outOfOrder ? "working" : "out_of_order")}
            className="link text-xs"
          >
            {outOfOrder ? t.dorm.laundry.admin.enable : t.dorm.laundry.admin.disable}
          </button>
        )}
      </div>

      {admin.step === "counting" && <p className="note">{t.dorm.laundry.admin.counting}</p>}
      {(admin.step === "confirm" || admin.step === "saving") && (
        <div role="group" className="panel space-y-2 bg-surface-2 px-3 py-3">
          <p className="text-sm">
            {admin.target === "out_of_order"
              ? t.dorm.laundry.admin.disableConfirm(admin.count)
              : t.dorm.laundry.admin.enableConfirm}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={admin.step === "saving"}
              onClick={() => void confirmAdmin()}
              className={`btn-primary ${TOUCH}`}
            >
              {t.dorm.laundry.admin.yes}
            </button>
            <button
              type="button"
              onClick={() => setAdmin({ step: "idle" })}
              className={`btn-secondary ${TOUCH}`}
            >
              {t.dorm.laundry.admin.no}
            </button>
          </div>
        </div>
      )}
      {adminFailed && (
        <p role="alert" className="error-text">
          {t.dorm.laundry.admin.failed}
        </p>
      )}

      {reporting && (
        <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            void sendIssue();
          }}
          className="panel space-y-3 bg-surface-2 px-3 py-3"
        >
          <fieldset className="space-y-1.5">
            <legend className="mb-1.5 text-sm font-semibold">{t.dorm.laundry.issue.title}</legend>
            {MACHINE_ISSUE_KINDS.map((option) => (
              <label
                key={option}
                className={`flex ${TOUCH} cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-sm has-checked:border-fg-subtle has-checked:bg-surface-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-fg`}
              >
                <input
                  type="radio"
                  name={`${formId}-kind`}
                  value={option}
                  checked={kind === option}
                  onChange={() => setKind(option)}
                  className="accent-fg"
                />
                {t.dorm.laundry.issue.kinds[option]}
              </label>
            ))}
          </fieldset>
          <label className="block space-y-1.5">
            <span className="field-label">{t.dorm.laundry.issue.note}</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              aria-invalid={noteTooLong}
              className="field h-auto py-2"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!kind || noteTooLong || issuePending}
              className={`btn-primary ${TOUCH}`}
            >
              {t.dorm.laundry.issue.send}
            </button>
            <button
              type="button"
              onClick={() => setReporting(false)}
              className={`btn-secondary ${TOUCH}`}
            >
              {t.dorm.laundry.issue.cancel}
            </button>
          </div>
        </form>
      )}
      {issueOutcome === "sent" && (
        <p role="status" className="text-sm text-fg-muted">
          {t.dorm.laundry.issue.sent}
        </p>
      )}
      {issueOutcome && issueOutcome !== "sent" && (
        <p role="alert" className="error-text">
          {t.dorm.laundry.issue.errors[issueOutcome]}
        </p>
      )}
    </div>
  );
}
