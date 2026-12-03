"use client";

import Link from "next/link";
import { ReportForm } from "@/features/dorm/components/ReportForm";
import { useMessages } from "@/lib/i18n/use-locale";

export default function NewReportPage() {
  const t = useMessages();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <Link href="/dorm/reports" className="link text-sm">
          {t.dorm.reports.backToList}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t.dorm.reports.newTitle}</h1>
      </div>
      <ReportForm />
    </div>
  );
}
