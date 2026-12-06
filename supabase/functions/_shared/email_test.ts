import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { sendEmail } from "./email.ts";

const from = "UBB Campus <test@example.test>"; // given in every test, so none reads the environment
const email = { to: "admin@example.test", subject: "Subiect", html: "<p>Salut</p>", text: "Salut" };

Deno.test("without an API key the email is written to the log and counted as sent", async () => {
  const lines: string[] = [];
  const result = await sendEmail(email, { apiKey: "", from, log: (m) => lines.push(m) });
  assertEquals(result, { ok: true, mode: "console" });
  assertStringIncludes(lines.join("\n"), "admin@example.test");
  assertStringIncludes(lines.join("\n"), "Subiect");
});

Deno.test("with an API key it posts to Resend with the key in the header", async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const fetchImpl = ((url: string, init: RequestInit) => {
    seen = { url, init };
    return Promise.resolve(new Response("{}", { status: 200 }));
  }) as unknown as typeof fetch;
  const result = await sendEmail(email, { apiKey: "re_secret", from: "A <a@example.test>", fetchImpl });
  assertEquals(result, { ok: true, mode: "resend" });
  assertEquals(seen!.url, "https://api.resend.com/emails");
  assertEquals((seen!.init.headers as Record<string, string>).Authorization, "Bearer re_secret");
  const body = JSON.parse(seen!.init.body as string);
  assertEquals(body.to, ["admin@example.test"]);
  assertEquals(body.from, "A <a@example.test>");
});

Deno.test("a Resend error gives the status and never the key", async () => {
  const fetchImpl = (() => Promise.resolve(new Response("nope re_secret", { status: 422 }))) as unknown as typeof fetch;
  const result = await sendEmail(email, { apiKey: "re_secret", from, fetchImpl });
  assertEquals(result, { ok: false, error: "Resend answered 422" });
});

Deno.test("a network failure is an error, not an exception, and has no key", async () => {
  const fetchImpl = (() => Promise.reject(new Error("boom re_secret"))) as unknown as typeof fetch;
  const result = await sendEmail(email, { apiKey: "re_secret", from, fetchImpl });
  assertEquals(result.ok, false);
  assertEquals(JSON.stringify(result).includes("re_secret"), false);
});
