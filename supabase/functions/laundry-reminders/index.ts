// TODO-57: emails students 30 minutes before their laundry slot.
//
// Started every 5 minutes by a scheduler (pg_cron + pg_net; locally see the end of
// supabase/seed.sql) with the shared secret in the x-webhook-secret header. Each run reads the
// upcoming bookings, claims each one by setting reminder_sent_at (an update that only succeeds
// while it is still null, so two runs at the same time cannot send the same reminder twice) and
// only then sends the email. If the send fails the claim is released and the next run tries again.

import { createClient } from "npm:@supabase/supabase-js@2";
import { sendEmail } from "../_shared/email.ts";
import { buildReminderEmail, REMINDER_WINDOW_MS, selectDueBookings } from "./reminders.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret) return json({ error: "WEBHOOK_SECRET is not set" }, 503);
  if (request.headers.get("x-webhook-secret") !== secret) return json({ error: "Unauthorized" }, 401);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const now = new Date();
  const { data: rows, error } = await db
    .from("laundry_bookings")
    .select("id, user_id, status, remind, reminder_sent_at, starts_at, laundry_machines(label)")
    .eq("status", "active")
    .eq("remind", true)
    .is("reminder_sent_at", null)
    .gt("starts_at", now.toISOString())
    .lte("starts_at", new Date(now.getTime() + REMINDER_WINDOW_MS).toISOString());
  if (error) {
    console.error("laundry-reminders: could not read bookings:", error.message);
    return json({ error: "Could not read bookings" }, 500);
  }

  const due = selectDueBookings(rows ?? [], now);
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const booking of due) {
    // Claim: only one run gets the row back.
    const { data: claimed } = await db
      .from("laundry_bookings")
      .update({ reminder_sent_at: now.toISOString() })
      .eq("id", booking.id)
      .is("reminder_sent_at", null)
      .eq("remind", true)
      .eq("status", "active")
      .select("id");
    if (!claimed || claimed.length === 0) {
      skipped++;
      continue;
    }

    const release = async () => {
      await db.from("laundry_bookings").update({ reminder_sent_at: null }).eq("id", booking.id);
    };

    const [{ data: userData }, { data: profile }] = await Promise.all([
      db.auth.admin.getUserById(booking.user_id),
      db.from("profiles").select("display_name").eq("id", booking.user_id).maybeSingle(),
    ]);
    const to = userData?.user?.email;
    if (!to) {
      // Nobody to write to: keep the claim so the run does not look at it again.
      skipped++;
      continue;
    }

    const machine = booking.laundry_machines as { label: string } | { label: string }[] | null;
    const machineLabel = (Array.isArray(machine) ? machine[0]?.label : machine?.label) ?? "mașina";

    const email = buildReminderEmail({
      to,
      displayName: profile?.display_name ?? "student",
      machineLabel,
      startsAt: booking.starts_at,
      now,
    });

    const result = await sendEmail(email);
    if (!result.ok) {
      failed++;
      await release();
      console.error(`laundry-reminders: booking ${booking.id} not sent: ${result.error}`);
      continue;
    }
    sent++;
  }

  console.log(`laundry-reminders: ${sent} sent, ${failed} failed, ${skipped} skipped`);
  return json({ sent, failed, skipped });
});
