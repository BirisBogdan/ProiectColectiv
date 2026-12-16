// TODO-72: emails about room requests.
//   - a new request (status 'pending')  -> the faculty's address, faculty_admin_contacts;
//   - the faculty's answer (approved, rejected, cancelled) -> the student who asked.
// The rules (who gets an email, and when not) are in rules.ts; the texts in request-email.ts.
//
// Started by a Database Webhook on insert and on update of room_requests.status (locally: the
// trigger at the end of supabase/seed.sql; on a hosted project: Database > Webhooks). Same shape as
// TODO-47's maintenance-report-email: the webhook only says "this request"; everything else is
// read from the database with service_role, so a forged request cannot make the function send
// text of its own. The shared secret (WEBHOOK_SECRET, header x-webhook-secret) keeps strangers
// from triggering emails. The function answers 202 at once and works in the background.
//
// At most one email per request and per status: room_requests.notified_status is claimed (set to
// the current status) before anything is sent, with an update that only succeeds when it is not
// already that status, so two webhook calls at once send one email. If sending fails the claim is
// released and the error is written to the log. The student's address is read from auth only here,
// never copied into a table the app can read.

import { createClient } from "npm:@supabase/supabase-js@2";
import { sendEmail } from "../_shared/email.ts";
import { buildDecisionEmail, buildNewRequestEmail, type RequestForEmail } from "./request-email.ts";
import { planNotification } from "./rules.ts";

const DEFAULT_SITE_URL = "http://localhost:3000";

// Provided by the Supabase Edge runtime: keeps the function alive until the promise is done.
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function processRequest(requestId: string): Promise<void> {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const siteUrl = Deno.env.get("SITE_URL") ?? DEFAULT_SITE_URL;

  const { data: request, error } = await db
    .from("room_requests")
    .select(
      "id, room_id, faculty_id, requested_by, starts_at, ends_at, attendees, reason, status, decided_by, decision_note, notified_status",
    )
    .eq("id", requestId)
    .maybeSingle();
  if (error || !request) return;

  const plan = planNotification(request);
  if ("skip" in plan) {
    console.log(`room-request-email: request ${request.id} skipped (${plan.skip})`);
    return;
  }

  // Claim: only one call gets past this for a given status.
  const previous = request.notified_status as string | null;
  const { data: claimed } = await db
    .from("room_requests")
    .update({ notified_status: request.status })
    .eq("id", request.id)
    .eq("status", request.status)
    .or(`notified_status.is.null,notified_status.neq.${request.status}`)
    .select("id");
  if (!claimed || claimed.length === 0) {
    console.log(`room-request-email: request ${request.id} already taken by another call`);
    return;
  }

  const release = async (reason: string) => {
    console.error(`room-request-email: request ${request.id} not sent (${reason})`);
    await db
      .from("room_requests")
      .update({ notified_status: previous })
      .eq("id", request.id)
      .eq("notified_status", request.status);
  };

  const [{ data: room }, { data: profile }] = await Promise.all([
    db.from("rooms").select("code, buildings(name)").eq("id", request.room_id).maybeSingle(),
    db.from("profiles").select("display_name").eq("id", request.requested_by).maybeSingle(),
  ]);
  if (!room) return await release("room_not_found");
  const building = Array.isArray(room.buildings) ? room.buildings[0] : room.buildings;

  const forEmail: RequestForEmail = {
    roomCode: room.code,
    buildingName: building?.name ?? "",
    startsAt: request.starts_at,
    endsAt: request.ends_at,
    attendees: request.attendees,
    reason: request.reason,
    requesterName: profile?.display_name ?? "un student",
  };

  let to: string | undefined;
  let email: { subject: string; text: string; html: string };
  if (plan.send === "faculty") {
    const { data: contact } = await db
      .from("faculty_admin_contacts")
      .select("email")
      .eq("faculty_id", request.faculty_id)
      .maybeSingle();
    to = contact?.email;
    if (!to) return await release("no_contact: the faculty has no row in faculty_admin_contacts");
    email = buildNewRequestEmail(forEmail, siteUrl);
  } else {
    const { data: user } = await db.auth.admin.getUserById(request.requested_by);
    to = user?.user?.email ?? undefined;
    if (!to) return await release("no_student_address");
    email = buildDecisionEmail(forEmail, plan.status, request.decision_note, siteUrl);
  }

  const result = await sendEmail({ to, ...email });
  if (!result.ok) return await release(`send_failed: ${result.error}`);
  console.log(`room-request-email: request ${request.id} (${request.status}) sent (${result.mode})`);
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret) return json({ error: "WEBHOOK_SECRET is not set" }, 503);
  if (request.headers.get("x-webhook-secret") !== secret) return json({ error: "Unauthorized" }, 401);

  let requestId: unknown;
  try {
    const payload = await request.json();
    requestId = payload?.record?.id;
  } catch {
    return json({ error: "Invalid body" }, 400);
  }
  if (typeof requestId !== "string" || !ID_PATTERN.test(requestId)) return json({ error: "Invalid body" }, 400);

  EdgeRuntime.waitUntil(
    processRequest(requestId).catch((error) => {
      console.error("room-request-email failed:", error instanceof Error ? error.message : error);
    }),
  );
  return json({ status: "accepted" }, 202);
});
