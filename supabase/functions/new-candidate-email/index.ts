import { createClient } from "npm:@supabase/supabase-js@2";
import { buildDigestEmail, type DigestJob } from "./email.ts";

// E-mail to the team about new candidates (owner decisions 2026-12-17; migration 20261218090000_new_candidate_email.sql).
// Only one action, "tick": woken every 5 minutes by the database (new_candidate_email_kick). Harmless by hand: the database decides what
// is due (the 8 AM daily summary in each person's time zone, or the grouped "as they arrive" e-mail after 15 minutes) and leases it;
// this function only writes and sends the e-mails and reports back. Nothing else is exposed: the choice is saved by the app through
// set_new_candidate_email_setting.

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const APP_URL = (Deno.env.get("PATHWAY_APP_URL") || "https://nellio.app/").replace(/\/?$/, "/");
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function sendMail(to: string, mail: { subject: string; text: string; html: string }, idempotencyKey: string): Promise<boolean> {
  if (!RESEND_API_KEY) { console.log("new-candidate-email: e-mail skipped, RESEND_API_KEY is not configured."); return false; }
  try {
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `Nellio <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!result.ok) console.error("new-candidate-email: Resend refused the e-mail", result.status);
    return result.ok;
  } catch (error) {
    console.error("new-candidate-email: e-mail failed", error instanceof Error ? error.message : error);
    return false;
  }
}

async function tick(): Promise<Response> {
  const { data, error } = await admin!.rpc("new_candidate_email_due", { p_limit: 50 });
  if (error) throw error;
  let sent = 0, failed = 0;
  for (const item of (Array.isArray(data) ? data : []) as Row[]) {
    let ok = false;
    try {
      const mail = buildDigestEmail({
        language: item.language, mode: item.mode === "instant" ? "instant" : "daily", workspaceId: String(item.workspaceId),
        workspaceName: String(item.workspaceName || ""), jobs: (item.jobs || []) as DigestJob[], appUrl: APP_URL,
      });
      // One key per person, workspace and covered moment: a retry of the same e-mail is never delivered twice.
      ok = await sendMail(String(item.email), mail, `new-candidates/${item.userId}/${item.workspaceId}/${item.until}`);
    } catch (failure) {
      console.error("new-candidate-email: could not build the e-mail", failure instanceof Error ? failure.message : failure);
    }
    const { error: doneError } = await admin!.rpc("new_candidate_email_done", {
      p_user_id: item.userId, p_workspace_id: item.workspaceId, p_until: item.until, p_local_date: item.localDate || null, p_ok: ok,
    });
    if (doneError) console.error("new-candidate-email: could not record the result", doneError.message);
    if (ok) sent++; else failed++;
  }
  return json(200, { sent, failed });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  if (!admin) return json(503, { error: "The new candidate e-mail service is not configured." });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Send a valid request." }); }
  if (!body || body.action !== "tick") return json(400, { error: "Send a valid request." });
  try { return await tick(); }
  catch (error) {
    console.error("new-candidate-email: unexpected error", error instanceof Error ? error.message : error);
    return json(500, { error: "Something went wrong. Please try again." });
  }
});
