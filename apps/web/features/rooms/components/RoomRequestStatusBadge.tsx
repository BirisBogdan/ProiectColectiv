import type { RoomRequestStatus } from "@/features/rooms/request-source";
import type { Messages } from "@/lib/i18n/messages";

export function roomRequestStatusLabel(status: RoomRequestStatus, t: Messages): string {
  return t.rooms.myRequests.statuses[status];
}

const STYLE: Record<RoomRequestStatus, string> = {
  pending: "border-amber-400/40 text-amber-700 dark:text-amber-300",
  approved: "border-free/40 text-free",
  rejected: "border-busy/40 text-busy",
  cancelled: "border-line-strong text-fg-muted",
  expired: "border-line-strong text-fg-subtle",
};

/** The status in words („În așteptare”, „Aprobată”, …); the colour only adds to it. */
export function RoomRequestStatusBadge({ status, t }: { status: RoomRequestStatus; t: Messages }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${STYLE[status]}`}
    >
      {roomRequestStatusLabel(status, t)}
    </span>
  );
}
