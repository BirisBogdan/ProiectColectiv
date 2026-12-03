import type { ReportStatus } from "@/features/dorm/mock/types";
import type { Messages } from "@/lib/i18n/messages";

export function reportStatusLabel(status: ReportStatus, t: Messages): string {
  return t.dorm.reports.statuses[status];
}

const STYLE: Record<ReportStatus, string> = {
  sent: "border-line-strong text-fg-muted",
  in_progress: "border-amber-400/40 text-amber-300",
  resolved: "border-free/40 text-free",
};

/** The status in words ("Trimis", "În lucru", "Rezolvat"); colour only adds to it. */
export function ReportStatusBadge({ status, t }: { status: ReportStatus; t: Messages }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${STYLE[status]}`}
    >
      {reportStatusLabel(status, t)}
    </span>
  );
}
