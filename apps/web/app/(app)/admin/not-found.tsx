"use client";

import Link from "next/link";
import { useMessages } from "@/lib/i18n/use-locale";

// TODO-75: what someone without the faculty_admin role sees on /admin/*, worded like any
// missing page so it does not say that the page exists.
export default function AdminNotFound() {
  const t = useMessages();

  return (
    <div className="panel flex flex-col items-start gap-3 px-5 py-6">
      <h1 className="text-xl font-semibold tracking-tight">{t.admin.notFound.title}</h1>
      <Link href="/rooms" className="link text-sm">
        {t.admin.notFound.back}
      </Link>
    </div>
  );
}
