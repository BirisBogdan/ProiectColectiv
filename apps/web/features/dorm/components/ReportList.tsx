"use client";

import { ReportStatusBadge } from "@/features/dorm/components/ReportStatusBadge";
import { formatDateTime } from "@/features/dorm/lib/time";
import type { MaintenanceReport, ReportStatus } from "@/features/dorm/mock/types";
import { useLocale, useMessages } from "@/lib/i18n/use-locale";

/**
 * The buttons a dorm_admin sees for each status. Mirrors set_report_status in TODO-46
 * (sent → in_progress → resolved, sent → resolved); the database is what enforces it.
 */
export function allowedTransitions(status: ReportStatus): ReportStatus[] {
  switch (status) {
    case "sent":
      return ["in_progress", "resolved"];
    case "in_progress":
      return ["resolved"];
    case "resolved":
      return [];
  }
}

/** Newest first, as the list shows them. */
export function sortReports(reports: MaintenanceReport[]): MaintenanceReport[] {
  return [...reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const TOUCH = "min-h-11";

export function ReportList({
  reports,
  empty,
  busyId = null,
  onSetStatus,
}: {
  reports: MaintenanceReport[];
  empty: string;
  busyId?: string | null;
  /** Only for the dorm_admin: shows the allowed transitions as buttons. */
  onSetStatus?: (report: MaintenanceReport, status: ReportStatus) => void;
}) {
  const t = useMessages();
  const locale = useLocale();

  if (reports.length === 0) {
    return <p className="panel px-4 py-6 text-center text-sm text-fg-muted">{empty}</p>;
  }

  return (
    <ul className="panel divide-y divide-line">
      {sortReports(reports).map((report) => {
        const where = report.roomNumber
          ? t.dorm.reports.inRoom(report.roomNumber)
          : report.location;
        const actions = onSetStatus ? allowedTransitions(report.status) : [];
        return (
          <li key={report.id} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-sm font-semibold">{t.dorm.reports.categories[report.category]}</p>
              <ReportStatusBadge status={report.status} t={t} />
            </div>
            <p className="text-sm break-words whitespace-pre-line text-fg-muted">
              {report.description}
            </p>
            <p className="note">
              {[
                where,
                report.photoPath ? t.dorm.reports.withPhoto : null,
                t.dorm.reports.changed(formatDateTime(report.statusChangedAt, locale)),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {actions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {actions.map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => onSetStatus?.(report, status)}
                    className={`${status === "resolved" ? "btn-primary" : "btn-secondary"} ${TOUCH}`}
                  >
                    {t.dorm.reports.actions[status as "in_progress" | "resolved"]}
                  </button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
