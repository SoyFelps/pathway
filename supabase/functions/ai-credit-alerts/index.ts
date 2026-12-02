import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildAlertEmail } from "./email.ts";
import { buildExtraEmail } from "./extra-email.ts";

// AI credits, phase 4 (plano-creditos-ia.md): tells the OWNER of a workspace by e-mail, once per period, when the period's AI credits reach 80%.
// A database job wakes this function every 10 minutes, only when a period is due (ai_credit_alerts_tick). JWT is OFF: the function does nothing a caller
// could abuse (it sends only what the database says is due, once, to the owner), so it is harmless to call by hand. Without RESEND_API_KEY it sends nothing
// and marks nothing. A period is CLAIMED before the e-mail and given back if the e-mail fails, so two runs can never send twice and a failure is retried.

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const APP_URL = (Deno.env.get("PATHWAY_APP_URL") || "https://nellio.app/").replace(/\/?$/, "/");
const admin = projectUrl && serviceKey ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

async function sendMail(to: string, mail: { subject: string; text: string; html: string }): Promise<boolean> {
  try {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `Nellio <${EMAIL_FROM}>`, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!result.ok) console.error("ai-credit-alerts: e-mail refused", result.status);
    return result.ok;
  } catch (error) {
    console.error("ai-credit-alerts: e-mail failed", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  if (!admin) return reply(503, { error: "not_configured" });
  if (!RESEND_API_KEY) return reply(200, { skipped: "e-mail_not_configured" });
  try {
    const { data: due, error } = await admin.rpc("ai_credit_alerts_due", { p_limit: 20 });
    if (error) throw error;
    let sent = 0, failed = 0;
    for (const item of Array.isArray(due) ? due : []) {
      const { data: claimed, error: claimError } = await admin.rpc("ai_credit_alert_claim", { p_workspace_id: item.workspace_id, p_period_start: item.period_start });
      if (claimError || claimed !== true) continue; // another run has it
      const ok = item.owner_email
        ? await sendMail(item.owner_email, buildAlertEmail({
          workspaceName: item.workspace_name, percent: item.percent, used: item.used, limit: item.credit_limit, periodEnd: item.period_end, language: item.owner_language, appUrl: APP_URL,
        }))
        : false;
      if (ok) sent++;
      else {
        failed++;
        await admin.rpc("ai_credit_alert_release", { p_workspace_id: item.workspace_id, p_period_start: item.period_start }); // tried again at the next tick
      }
    }
    // Pay as you go (phase 6): started, 80% and 100% of the limit, and a failed charge. Same rule: claim first, send, give it back if the e-mail fails.
    const { data: extraDue, error: extraError } = await admin.rpc("ai_extra_alerts_due", { p_limit: 20 });
    if (extraError) throw extraError;
    let extraSent = 0, extraFailed = 0;
    for (const item of Array.isArray(extraDue) ? extraDue : []) {
      const { data: claimed, error: claimError } = await admin.rpc("ai_extra_alert_claim", { p_workspace_id: item.workspace_id, p_period_start: item.period_start, p_kind: item.kind, p_ref: item.ref });
      if (claimError || claimed !== true) continue;
      const ok = item.owner_email
        ? await sendMail(item.owner_email, buildExtraEmail({
          kind: item.kind, workspaceName: item.workspace_name, usedCents: item.used_cents, capUsd: item.cap_usd == null ? null : Number(item.cap_usd), amountCents: item.amount_cents,
          priceCents: item.price_cents, periodEnd: item.period_end, language: item.owner_language, appUrl: APP_URL,
        }))
        : false;
      if (ok) extraSent++;
      else {
        extraFailed++;
        await admin.rpc("ai_extra_alert_release", { p_workspace_id: item.workspace_id, p_period_start: item.period_start, p_kind: item.kind, p_ref: item.ref });
      }
    }
    return reply(200, { due: Array.isArray(due) ? due.length : 0, sent, failed, extraDue: Array.isArray(extraDue) ? extraDue.length : 0, extraSent, extraFailed });
  } catch (error) {
    console.error("ai-credit-alerts error:", error instanceof Error ? error.message : "unknown error");
    return reply(500, { error: "server_error" });
  }
});
