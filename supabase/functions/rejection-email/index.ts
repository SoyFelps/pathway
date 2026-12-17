import { createClient } from "npm:@supabase/supabase-js@2";
import { companyLogoUrl } from "./brand-mail.ts";
import { type BuiltEmail, buildRejectionEmail } from "./email.ts";

// Automatic rejection e-mail (owner decisions 2026-12-17; migration 20261217100000_rejection_email.sql).
// Only one action, "tick": woken every minute by the database (rejection_email_kick), and only when an e-mail is due. It sends the
// rejection e-mails whose 24 hours have passed. Harmless by hand: it only touches rows already due. Nothing else is exposed: the switch,
// the text and the cancelling are database functions called by the app.
// Before sending it checks again: the company still has the switch on, the candidate is still in Failed, the workspace is not scheduled
// for deletion (those wait until a restore). Sent from EMAIL_FROM (the no-reply address) with the company's name as the sender name.

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const MAX_ATTEMPTS = 8;
const BATCH = 50;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function sendMail(to: string, mail: BuiltEmail, idempotencyKey: string): Promise<boolean> {
  if (!RESEND_API_KEY) { console.log("rejection-email: e-mail skipped, RESEND_API_KEY is not configured."); return false; }
  try {
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `${mail.fromName} <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!result.ok) console.error("rejection-email: Resend refused the e-mail", result.status);
    return result.ok;
  } catch (error) {
    console.error("rejection-email: e-mail failed", error instanceof Error ? error.message : error);
    return false;
  }
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

async function cancel(row: Row, reason: "turned_off" | "not_failed") {
  await admin!.from("rejection_emails").update({ state: "cancelled", cancel_reason: reason, cancelled_at: new Date().toISOString(), lease_until: null })
    .eq("id", row.id).eq("state", "pending");
}

/** "sent", "cancelled" or "retry". */
async function process(row: Row): Promise<"sent" | "cancelled" | "retry"> {
  const [{ data: setting }, { data: flow }, { data: applications }] = await Promise.all([
    row.company_id
      ? admin!.from("company_rejection_settings").select("enabled,custom_body").eq("company_id", row.company_id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin!.from("application_flows").select("job_title,company_id,interview_language").eq("id", row.flow_id).maybeSingle(),
    admin!.from("applicants").select("candidate_name,status,updated_at").eq("flow_id", row.flow_id).ilike("candidate_email", escapeLike(row.candidate_email)).order("updated_at", { ascending: false }),
  ]);
  if (!setting?.enabled || !flow || flow.company_id !== row.company_id) { await cancel(row, "turned_off"); return "cancelled"; }
  const list = (applications || []) as Row[];
  if (!list.length || !list.some((item) => item.status === "failed")) { await cancel(row, "not_failed"); return "cancelled"; }
  const { data: company } = await admin!.from("workspace_companies").select("name,logo_path,primary_color").eq("id", row.company_id).maybeSingle();
  const mail = buildRejectionEmail({
    language: flow.interview_language || row.language, customBody: setting.custom_body, candidateName: String(list[0].candidate_name || ""),
    jobTitle: String(flow.job_title || ""), companyName: String(company?.name || ""),
    brandLogoUrl: companyLogoUrl(projectUrl, company?.logo_path), brandColor: company?.primary_color || null,
  });
  if (!(await sendMail(row.candidate_email, mail, `rejection/${row.id}`))) return "retry";
  await admin!.from("rejection_emails").update({ state: "sent", sent_at: new Date().toISOString(), lease_until: null }).eq("id", row.id).eq("state", "pending");
  return "sent";
}

async function tick(): Promise<Response> {
  const now = new Date().toISOString();
  const { data: frozenRows, error: frozenError } = await admin!.from("workspace_deletion_schedules").select("workspace_id");
  if (frozenError) throw frozenError;
  const frozen = new Set((frozenRows || []).map((item: Row) => item.workspace_id));
  const { data: due, error } = await admin!.from("rejection_emails").select("*").eq("state", "pending").lte("next_at", now).or(`lease_until.is.null,lease_until.lt.${now}`).limit(BATCH);
  if (error) throw error;
  let sent = 0, cancelled = 0, retried = 0;
  for (const row of (due || []).filter((item: Row) => !frozen.has(item.workspace_id))) {
    // Claimed with a short lease so two ticks never send the same one.
    const { data: claimed } = await admin!.from("rejection_emails").update({ lease_until: new Date(Date.now() + 120_000).toISOString(), attempts: (row.attempts || 0) + 1 })
      .eq("id", row.id).eq("state", "pending").or(`lease_until.is.null,lease_until.lt.${now}`).select("*").maybeSingle();
    if (!claimed) continue;
    let outcome: "sent" | "cancelled" | "retry" = "retry";
    try { outcome = await process(claimed); }
    catch (failure) { console.error("rejection-email: could not process", failure instanceof Error ? failure.message : failure); }
    if (outcome === "sent") sent++;
    else if (outcome === "cancelled") cancelled++;
    else {
      retried++;
      const attempts = claimed.attempts || 1;
      const update = attempts >= MAX_ATTEMPTS
        ? { state: "failed", lease_until: null }
        : { lease_until: null, next_at: new Date(Date.now() + Math.min(60, 2 ** attempts) * 60_000).toISOString() };
      await admin!.from("rejection_emails").update(update).eq("id", claimed.id).eq("state", "pending");
    }
  }
  return json(200, { sent, cancelled, retried });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  if (!admin) return json(503, { error: "The rejection e-mail service is not configured." });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Send a valid request." }); }
  if (!body || body.action !== "tick") return json(400, { error: "Send a valid request." });
  try { return await tick(); }
  catch (error) {
    console.error("rejection-email: unexpected error", error instanceof Error ? error.message : error);
    return json(500, { error: "Something went wrong. Please try again." });
  }
});
