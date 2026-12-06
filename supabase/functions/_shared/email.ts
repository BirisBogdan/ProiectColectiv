// Sends an email through Resend (TODO-47). TODO-57 uses it too.
// Without RESEND_API_KEY nothing is sent: the email is written to the console and counted as
// sent, so everything works locally without an account (CLAUDE.md section 3.9).

export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type SendResult = { ok: true; mode: "resend" | "console" } | { ok: false; error: string };

export interface SendOptions {
  apiKey?: string;
  from?: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

const RESEND_URL = "https://api.resend.com/emails";
// Resend's shared test sender; a real project sets EMAIL_FROM to an address on its own domain.
const DEFAULT_FROM = "UBB Campus <onboarding@resend.dev>";

export async function sendEmail(email: Email, options: SendOptions = {}): Promise<SendResult> {
  const apiKey = options.apiKey ?? Deno.env.get("RESEND_API_KEY") ?? "";
  const from = options.from ?? Deno.env.get("EMAIL_FROM") ?? DEFAULT_FROM;
  const log = options.log ?? console.log;

  if (!apiKey) {
    log(`[email, not sent: no RESEND_API_KEY]\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`);
    return { ok: true, mode: "console" };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [email.to], subject: email.subject, html: email.html, text: email.text }),
    });
    if (!response.ok) {
      // The status only: the answer or the request could carry the key or the address.
      return { ok: false, error: `Resend answered ${response.status}` };
    }
    return { ok: true, mode: "resend" };
  } catch {
    return { ok: false, error: "Resend could not be reached" };
  }
}
