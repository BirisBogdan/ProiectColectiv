// When a room request email is sent, and to whom (TODO-72). A pure function, tested without a
// database or a network.
//
// Two emails exist:
//   - to the faculty, when a request is created (status 'pending');
//   - to the student, when the status changes to approved, rejected or cancelled by someone who is
//     not the student. That covers the admin's own decisions and the requests rejected on their own
//     when the admin approves an overlapping one (they carry decided_by as well, and a note).
// The student's own cancellation (cancel_my_room_request) leaves decided_by empty and sends nothing;
// neither does a change with no decider at all.
//
// At most one email per request and per status: notified_status holds the status the last email was
// about, so a second webhook call for the same status sends nothing.

export const DECISION_STATUSES = ["approved", "rejected", "cancelled"] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export interface RequestState {
  status: string;
  decided_by: string | null;
  notified_status: string | null;
}

export type Plan =
  | { send: "faculty" }
  | { send: "student"; status: DecisionStatus }
  | { skip: "already_notified" | "not_decided_by_staff" | "unknown_status" };

function isDecisionStatus(status: string): status is DecisionStatus {
  return (DECISION_STATUSES as readonly string[]).includes(status);
}

export function planNotification(request: RequestState): Plan {
  if (request.notified_status === request.status) return { skip: "already_notified" };
  if (request.status === "pending") return { send: "faculty" };
  if (isDecisionStatus(request.status)) {
    if (!request.decided_by) return { skip: "not_decided_by_staff" };
    return { send: "student", status: request.status };
  }
  return { skip: "unknown_status" };
}
