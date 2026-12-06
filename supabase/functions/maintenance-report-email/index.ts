// TODO-47: emails the dorm administrator when a maintenance report is created.
//
// Started by a Database Webhook on insert into maintenance_reports (locally: the trigger at the end
// of supabase/seed.sql). Why on insert and not on attach_report_photo: a report without a photo
// never calls attach_report_photo, so it would never be emailed. The photo is uploaded just after
// the report is created, so the function waits a few seconds (PHOTO_WAIT_MS) and reads the report
// again before it builds the email. A photo that takes longer is simply not in the email.
// Because of that wait the function answers 202 at once and does the work in the background
// (EdgeRuntime.waitUntil): the webhook only waits a few seconds for an answer.
//
// The webhook only says "this report"; everything else is read from the database with service_role,
// so a forged request cannot make the function send text of its own. The shared secret
// (WEBHOOK_SECRET, header x-webhook-secret) keeps strangers from triggering emails.

import { createClient } from "npm:@supabase/supabase-js@2";
import { sendEmail } from "../_shared/email.ts";
import { buildReportEmail, PHOTO_LINK_DAYS } from "./report-email.ts";
import { ANTI_SPAM_WINDOW_MS, isDuplicateOfRecent } from "./rules.ts";

const DEFAULT_PHOTO_WAIT_MS = 15_000;

// Provided by the Supabase Edge runtime: keeps the function alive until the promise is done.
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function processReport(reportId: string): Promise<void> {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const markError = async (message: string) => {
    await db.from("maintenance_reports").update({ email_error: message.slice(0, 300) }).eq("id", reportId);
  };

  // Wait for the photo, then read the report.
  const wait = Number(Deno.env.get("PHOTO_WAIT_MS") ?? DEFAULT_PHOTO_WAIT_MS);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

  const { data: report, error: reportError } = await db
    .from("maintenance_reports")
    .select("id, dorm_id, dorm_room_id, user_id, category, description, location, photo_path, created_at, emailed_at")
    .eq("id", reportId)
    .maybeSingle();
  if (reportError || !report) return;
  if (report.emailed_at) return;

  const { data: contact } = await db
    .from("dorm_admin_contacts")
    .select("email")
    .eq("dorm_id", report.dorm_id)
    .maybeSingle();
  if (!contact) {
    await markError("no_contact: the dorm has no row in dorm_admin_contacts");
    return;
  }

  // Anti-spam: an email for the same category and place already went out in the last 2 hours.
  const now = new Date();
  const { data: recent } = await db
    .from("maintenance_reports")
    .select("category, dorm_room_id, location, emailed_at")
    .eq("dorm_id", report.dorm_id)
    .neq("id", report.id)
    .gt("emailed_at", new Date(now.getTime() - ANTI_SPAM_WINDOW_MS).toISOString());
  if (isDuplicateOfRecent(report, recent ?? [], now)) {
    await markError("duplicate_recent: an email for the same category and place went out in the last 2 hours");
    return;
  }

  const [{ data: dorm }, { data: room }, { data: profile }] = await Promise.all([
    db.from("dorms").select("name").eq("id", report.dorm_id).maybeSingle(),
    report.dorm_room_id
      ? db.from("dorm_rooms").select("number").eq("id", report.dorm_room_id).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("profiles").select("display_name").eq("id", report.user_id).maybeSingle(),
  ]);

  let photoUrl: string | null = null;
  if (report.photo_path) {
    const { data: signed } = await db.storage
      .from("maintenance-photos")
      .createSignedUrl(report.photo_path, PHOTO_LINK_DAYS * 24 * 60 * 60);
    photoUrl = signed?.signedUrl ?? null;
  }

  const email = buildReportEmail({
    category: report.category,
    description: report.description,
    location: report.location,
    roomNumber: room?.number ?? null,
    dormName: dorm?.name ?? "căminul",
    authorName: profile?.display_name ?? "un rezident",
    createdAt: report.created_at,
    photoUrl,
  });

  const result = await sendEmail({ to: contact.email, ...email });
  if (!result.ok) {
    await markError(`send_failed: ${result.error}`);
    return;
  }

  await db
    .from("maintenance_reports")
    .update({ emailed_at: new Date().toISOString(), email_error: null })
    .eq("id", report.id);
  console.log(`maintenance-report-email: report ${report.id} sent (${result.mode})`);
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret) return json({ error: "WEBHOOK_SECRET is not set" }, 503);
  if (request.headers.get("x-webhook-secret") !== secret) return json({ error: "Unauthorized" }, 401);

  let reportId: unknown;
  try {
    const payload = await request.json();
    reportId = payload?.record?.id;
  } catch {
    return json({ error: "Invalid body" }, 400);
  }
  if (typeof reportId !== "string") return json({ error: "Invalid body" }, 400);

  EdgeRuntime.waitUntil(
    processReport(reportId).catch((error) => {
      console.error("maintenance-report-email failed:", error instanceof Error ? error.message : error);
    }),
  );
  return json({ status: "accepted" }, 202);
});
