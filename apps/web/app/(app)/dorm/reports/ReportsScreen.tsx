"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getDormReports, getMyReports, IS_DEMO, setReportStatus } from "@/features/dorm/backend";
import { ReportList } from "@/features/dorm/components/ReportList";
import {
  REPORT_STATUSES,
  type MaintenanceReport,
  type ReportStatus,
} from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

type Loaded = { mine: MaintenanceReport[]; dorm: MaintenanceReport[] | null };

export function ReportsScreen() {
  const t = useMessages();
  const justSent = useSearchParams().get("sent") === "1";
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState<ReportStatus | "all">("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionFailed, setActionFailed] = useState(false);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let disposed = false;
    Promise.all([getMyReports(), getDormReports()])
      .then(([mine, dorm]) => {
        if (disposed) return;
        setData({ mine, dorm });
        setFailed(false);
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
    };
  }, [version]);

  async function changeStatus(report: MaintenanceReport, status: ReportStatus) {
    setBusyId(report.id);
    setActionFailed(false);
    const result = await setReportStatus(report.id, status).catch(() => ({ ok: false as const }));
    setBusyId(null);
    if (!result.ok) setActionFailed(true);
    reload();
  }

  const dormReports = data?.dorm?.filter((report) => filter === "all" || report.status === filter);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <Link href="/dorm" className="link text-sm">
          {t.dorm.reports.back}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.reports.title}</h1>
          <Link href="/dorm/reports/new" className="btn-primary min-h-11">
            {t.dorm.reports.new}
          </Link>
        </div>
      </div>

      {justSent && (
        <p role="status" className="panel border-free/40 px-4 py-3 text-sm text-free">
          {t.dorm.reports.sent}
        </p>
      )}

      {failed && !data && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{t.dorm.error}</p>
          <button type="button" onClick={reload} className="btn-secondary">
            {t.dorm.retry}
          </button>
        </div>
      )}
      {!failed && !data && <p className="note">{t.dorm.loading}</p>}

      {data && (
        <section aria-labelledby="my-reports" className="space-y-2">
          <h2 id="my-reports" className="text-sm font-semibold">
            {t.dorm.reports.mine}
          </h2>
          <ReportList reports={data.mine} empty={t.dorm.reports.empty} />
        </section>
      )}

      {data?.dorm && (
        <section aria-labelledby="dorm-reports" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="dorm-reports" className="text-sm font-semibold">
              {t.dorm.reports.all}
            </h2>
            <label className="space-y-1">
              <span className="field-label">{t.dorm.reports.filter}</span>
              <select
                value={filter}
                onChange={(event) => setFilter(event.target.value as ReportStatus | "all")}
                className="field min-h-11 w-auto"
              >
                <option value="all">{t.dorm.reports.filterAll}</option>
                {REPORT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t.dorm.reports.statuses[status]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {actionFailed && (
            <p role="alert" className="error-text">
              {t.dorm.reports.actionFailed}
            </p>
          )}
          <ReportList
            reports={dormReports ?? []}
            empty={t.dorm.reports.allEmpty}
            busyId={busyId}
            onSetStatus={(report, status) => void changeStatus(report, status)}
          />
        </section>
      )}
      {IS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
