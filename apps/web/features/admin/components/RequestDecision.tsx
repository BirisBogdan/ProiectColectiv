"use client";

import { useId, useState } from "react";
import { decisionNoteMissing, type DecisionKind } from "@/features/admin/lib/queue";
import {
  approveRoomRequest,
  cancelApprovedRoomRequest,
  DECISION_NOTE_MAX,
  DECISION_NOTE_MIN,
  rejectRoomRequest,
  type AdminRoomRequest,
} from "@/features/rooms/request-source";
import { useMessages } from "@/lib/i18n/use-locale";

const TOUCH = "min-h-11";

export interface DecisionOutcome {
  kind: DecisionKind;
  roomCode: string;
  /** Overlapping pending requests that approve_room_request rejected (TODO-70). */
  autoRejected: number;
}

/**
 * TODO-75: the admin's answer to one request. "Aprobă" (optional note) and "Respinge" (required
 * note) while it is pending; "Anulează aprobarea" (required note) once approved. Every choice
 * opens the note first, so one tap never decides.
 */
export function RequestDecision({
  request,
  onDecided,
}: {
  request: AdminRoomRequest;
  onDecided: (outcome: DecisionOutcome) => void;
}) {
  const t = useMessages();
  const a = t.admin.requests;
  const id = useId();
  const [kind, setKind] = useState<DecisionKind | null>(null);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (request.status !== "pending" && request.status !== "approved") return null;

  function open(next: DecisionKind) {
    setKind(next);
    setNote("");
    setError(null);
  }

  async function submit(current: DecisionKind) {
    if (decisionNoteMissing(current, note)) {
      setError(a.noteTooShort(DECISION_NOTE_MIN));
      return;
    }
    setPending(true);
    setError(null);
    const result =
      current === "approve"
        ? await approveRoomRequest(request.id, note.trim() || null)
        : current === "reject"
          ? await rejectRoomRequest(request.id, note)
          : await cancelApprovedRoomRequest(request.id, note);
    setPending(false);
    if (!result.ok) {
      setError(a.errors[result.error]);
      return;
    }
    setKind(null);
    onDecided({
      kind: current,
      roomCode: request.roomCode,
      autoRejected: result.data.autoRejected,
    });
  }

  if (kind === null) {
    return (
      <div className="flex flex-wrap gap-2">
        {request.status === "pending" ? (
          <>
            <button
              type="button"
              onClick={() => open("approve")}
              className={`btn-primary ${TOUCH}`}
            >
              {a.approve}
            </button>
            <button
              type="button"
              onClick={() => open("reject")}
              className={`btn-secondary ${TOUCH}`}
            >
              {a.reject}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => open("cancel")} className={`btn-secondary ${TOUCH}`}>
            {a.cancelApproval}
          </button>
        )}
      </div>
    );
  }

  const required = kind !== "approve";
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit(kind);
      }}
      className="space-y-3"
    >
      <label className="block space-y-1.5">
        <span className="field-label">{required ? a.noteRequired : a.noteOptional}</span>
        <textarea
          autoFocus
          rows={3}
          maxLength={DECISION_NOTE_MAX}
          required={required}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setError(null);
          }}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          className="field min-h-20 resize-y py-2"
        />
      </label>
      {error && (
        <p id={`${id}-error`} role="alert" className="error-text">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          className={`${kind === "approve" ? "btn-primary" : "btn-secondary"} ${TOUCH}`}
        >
          {pending ? a.saving : a.confirm[kind]}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => setKind(null)}
          className={`link ${TOUCH} px-2 text-sm`}
        >
          {a.back}
        </button>
      </div>
    </form>
  );
}
