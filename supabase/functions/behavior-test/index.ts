import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { companyLogoUrl } from "./brand-mail.ts";
import { buildCandidateEmail, emailLanguage } from "./email.ts";
import {
  type BehaviorResult, candidateView, checkAnswers, cleanProgress, hashToken, looksLikeToken, newToken, profileExpiry, resultOf, shuffledOrder,
  STATEMENT_SET, UUID_RE, validOrder, validResult, VIEW_DAYS_AFTER,
} from "./logic.ts";

// Behavioral profile test (plano-teste-comportamental.md, owner decisions 2026-12-07). No AI: the answers are scored here, in code.
//  * Public page behavior.html (no sign-in, only the secret of the link): the candidate moved into the Behavioral column weighs 46 pairs
//    of statements. Opening the page never changes anything; saving does. At the end the candidate sees their own profile (not the
//    coherence note, not the interview questions) through the same link for 7 more days.
//  * Nellio profile: only when the candidate ticks the consent box, the result is kept by Nellio (behavior_profiles, no company) for
//    6 months; a later test anywhere in Nellio offers "use this result" or "take it again". A reused result never extends the 6 months and
//    never says which company or job it came from.
//  * Signed-in team: resend / check again / cancel a candidate's test (people who review candidates).
//  * tick (woken every 10 seconds by the database, only when something is due): sends the tests and the reminders.
// The browser only READS the company tables (database policies); every change goes through here, as service role, after the checks below.

const APP_ORIGINS = new Set([
  "https://soyfelps.github.io",
  "https://nellio.app",
  "http://localhost:8765",
  "http://127.0.0.1:8765",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const publicKey = envJsonValue("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const APP_URL = (Deno.env.get("PATHWAY_APP_URL") || "https://nellio.app/").replace(/\/?$/, "/");
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const CANDIDATE_DAYS = 7;
const DAY = 24 * 3600_000;
const OPEN_TEST = ["pending", "blocked", "invited", "started"];

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

function response(req: Request, status: number, body: unknown): Response {
  const origin = req.headers.get("origin") || "";
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Vary": "Origin" });
  if (origin && APP_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, x-client-info, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Max-Age", "86400");
  }
  return status === 204 ? new Response(null, { status, headers }) : new Response(JSON.stringify(body), { status, headers });
}
const fail = (req: Request, status: number, message: string) => response(req, status, { error: message });
function databaseFailure(req: Request, error: { code?: string; message?: string }): Response {
  console.error("behavior-test: database error", error.code, error.message);
  return fail(req, 500, "Something went wrong. Please try again.");
}

// ---------------------------------------------------------------------------------------------------------------
// Data
async function planActive(workspaceId: string): Promise<boolean> {
  const { data, error } = await admin!.rpc("workspace_has_active_subscription", { p_workspace_id: workspaceId });
  if (error) throw error;
  return data === true;
}

async function testContext(test: Row) {
  const [{ data: flow }, { data: applicant }] = await Promise.all([
    admin!.from("application_flows").select("id,workspace_id,job_title,company_id,interview_language").eq("id", test.flow_id).maybeSingle(),
    admin!.from("applicants").select("candidate_name").eq("flow_id", test.flow_id).ilike("candidate_email", test.candidate_email.replace(/[\\%_]/g, "\\$&")).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  let companyName = "";
  let brandLogoUrl: string | null = null;
  let brandColor: string | null = null;
  const companyId = test.company_id || flow?.company_id || null;
  if (companyId) {
    const { data: company } = await admin!.from("workspace_companies").select("name,logo_path,primary_color").eq("id", companyId).maybeSingle();
    if (company?.name) companyName = company.name;
    brandLogoUrl = companyLogoUrl(projectUrl, company?.logo_path);
    brandColor = company?.primary_color || null;
  }
  if (!companyName) {
    const { data: workspace } = await admin!.from("workspaces").select("name").eq("id", test.workspace_id).maybeSingle();
    companyName = workspace?.name || "";
  }
  return { flow: (flow || {}) as Row, candidateName: String(applicant?.candidate_name || ""), jobTitle: String(flow?.job_title || ""), companyName, brandLogoUrl, brandColor };
}

async function addEvent(test: Row, kind: string, actor: "recruiter" | "candidate" | "system", actorUserId: string | null = null, data: Record<string, unknown> = {}) {
  const { error } = await admin!.from("behavior_test_events").insert({ test_id: test.id, workspace_id: test.workspace_id, kind, actor, actor_user_id: actorUserId, data });
  if (error) console.error("behavior-test: event not saved", error.message);
}

async function mintLink(testId: string, expiresAt: string): Promise<string> {
  const token = newToken();
  const { error } = await admin!.from("behavior_tokens").insert({ token_hash: await hashToken(token), test_id: testId, expires_at: expiresAt });
  if (error) throw error;
  return `${APP_URL}behavior.html#${token}`;
}

async function mailCandidate(test: Row, kind: "invite" | "reminder" | "resend", key: string): Promise<boolean> {
  if (!RESEND_API_KEY) { console.log("behavior-test: e-mail skipped, RESEND_API_KEY is not configured."); return false; }
  const ctx = await testContext(test);
  const pageUrl = await mintLink(test.id, test.expires_at);
  const mail = buildCandidateEmail({
    kind, language: test.language, candidateName: ctx.candidateName, jobTitle: ctx.jobTitle, companyName: ctx.companyName,
    pageUrl, expiresAt: new Date(test.expires_at), brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,
  });
  try {
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `${mail.fromName} <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `behavior-${kind}/${test.id}/${key}` },
      body: JSON.stringify({ from, to: [test.candidate_email], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!result.ok) console.error("behavior-test: Resend refused the e-mail", result.status);
    return result.ok;
  } catch (error) {
    console.error("behavior-test: e-mail failed", error instanceof Error ? error.message : error);
    return false;
  }
}

function testRow(t: Row) {
  return {
    id: t.id, flowId: t.flow_id, email: t.candidate_email, applicantId: t.applicant_id, state: t.state, blockedReason: t.blocked_reason,
    result: t.result, reusedFromCompletedAt: t.reused_from_completed_at, language: t.language, invitedAt: t.invited_at, reminderAt: t.reminder_at,
    startedAt: t.started_at, completedAt: t.completed_at, expiresAt: t.expires_at, createdAt: t.created_at,
  };
}

/** The candidate's saved Nellio profile, if there is one still valid (6 months from the test it came from). */
async function savedProfile(email: string): Promise<Row | null> {
  const { data } = await admin!.from("behavior_profiles").select("*").eq("email", email).gt("expires_at", new Date().toISOString()).maybeSingle();
  return data && validResult(data.result) ? data : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Sending a test (tick, and "Check again" of a blocked one)
async function sendPending(test: Row): Promise<"sent" | "blocked" | "retry"> {
  if (!(await planActive(test.workspace_id))) {
    await admin!.from("behavior_tests").update({ state: "blocked", blocked_reason: "no_plan", lease_until: null }).eq("id", test.id).eq("state", "pending");
    await addEvent(test, "blocked", "system", null, { reason: "no_plan" });
    return "blocked";
  }
  const ctx = await testContext(test);
  const now = Date.now();
  const { data: updated } = await admin!.from("behavior_tests").update({
    state: "invited", blocked_reason: null, company_id: ctx.flow.company_id || test.company_id || null, statement_set: STATEMENT_SET, item_order: shuffledOrder(),
    progress: {}, language: emailLanguage(ctx.flow.interview_language), invited_at: new Date(now).toISOString(), reminder_at: null,
    expires_at: new Date(now + CANDIDATE_DAYS * DAY).toISOString(), lease_until: null,
  }).eq("id", test.id).eq("state", "pending").select("*").maybeSingle();
  if (!updated) return "retry";
  const ok = await mailCandidate(updated, "invite", "1");
  await addEvent(updated, "sent", test.sent_by ? "recruiter" : "system", test.sent_by || null, { emailSent: ok });
  return "sent";
}

/** Workspaces scheduled for deletion (plano-exclusao-agendada.md): nothing new goes out from them; what waits is sent after a restore. */
async function frozenWorkspaces(): Promise<Set<string>> {
  const { data, error } = await admin!.from("workspace_deletion_schedules").select("workspace_id");
  if (error) throw error;
  return new Set((data || []).map((row: { workspace_id: string }) => row.workspace_id));
}

async function actionTick(req: Request) {
  let sent = 0, reminders = 0;
  const now = new Date().toISOString();
  const frozen = await frozenWorkspaces();
  // 1. Tests to send. Claimed with a short lease so two ticks never send the same one.
  const { data: due } = await admin!.from("behavior_tests").select("*").eq("state", "pending").lte("next_at", now).or(`lease_until.is.null,lease_until.lt.${now}`).limit(25);
  for (const test of (due || []).filter((row) => !frozen.has(row.workspace_id))) {
    const { data: claimed } = await admin!.from("behavior_tests").update({ lease_until: new Date(Date.now() + 60_000).toISOString(), attempts: (test.attempts || 0) + 1 })
      .eq("id", test.id).eq("state", "pending").or(`lease_until.is.null,lease_until.lt.${now}`).select("*").maybeSingle();
    if (!claimed) continue;
    try {
      if (await sendPending(claimed) === "sent") sent++;
    } catch (error) {
      console.error("behavior-test: send failed", error instanceof Error ? error.message : error);
      await admin!.from("behavior_tests").update({ lease_until: null, next_at: new Date(Date.now() + Math.min(30, 2 ** (claimed.attempts || 1)) * 60_000).toISOString() }).eq("id", claimed.id).eq("state", "pending");
    }
  }
  // 2. Reminders: day 4 of 7, only to people who have not started.
  const { data: late } = await admin!.from("behavior_tests").select("*").eq("state", "invited").is("reminder_at", null).lte("invited_at", new Date(Date.now() - 3 * DAY).toISOString()).gt("expires_at", now).limit(25);
  for (const test of (late || []).filter((row) => !frozen.has(row.workspace_id))) {
    const { data: claimed } = await admin!.from("behavior_tests").update({ reminder_at: new Date().toISOString() }).eq("id", test.id).eq("state", "invited").is("reminder_at", null).select("*").maybeSingle();
    if (!claimed) continue;
    if (await mailCandidate(claimed, "reminder", "1")) { reminders++; await addEvent(claimed, "reminder", "system"); }
  }
  return response(req, 200, { sent, reminders });
}

// ---------------------------------------------------------------------------------------------------------------
// Public page (the secret of the link)
async function fromToken(req: Request, body: Record<string, unknown>): Promise<Row | Response> {
  if (!looksLikeToken(body.token)) return fail(req, 404, "This link was not found.");
  const { data: token } = await admin!.from("behavior_tokens").select("*").eq("token_hash", await hashToken(body.token)).maybeSingle();
  if (!token) return fail(req, 404, "This link was not found.");
  if (Date.parse(token.expires_at) < Date.now()) return fail(req, 410, "This link has expired.");
  const { data: test } = await admin!.from("behavior_tests").select("*").eq("id", token.test_id).maybeSingle();
  return test || fail(req, 404, "This link was not found.");
}

async function publicView(t: Row) {
  const ctx = await testContext(t);
  const open = t.state === "invited" || t.state === "started";
  const previous = open ? await savedProfile(t.candidate_email) : null;
  return {
    state: t.state, language: t.language || "en", candidateName: ctx.candidateName, jobTitle: ctx.jobTitle,
    companyName: ctx.companyName, brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,
    itemOrder: open ? (t.item_order || []) : [], progress: open ? (t.progress || {}) : {}, expiresAt: t.expires_at,
    // the candidate's own saved profile (only to the holder of a link sent to that e-mail), to reuse or take again
    previous: previous ? { completedAt: previous.completed_at, profile: candidateView(previous.result) } : null,
    // after finishing: the candidate's own profile (never the coherence note)
    profile: t.state === "completed" && validResult(t.result) ? candidateView(t.result) : null,
    completedAt: t.completed_at, reusedFromCompletedAt: t.reused_from_completed_at,
  };
}

function closedMessage(state: string): string | null {
  if (state === "completed") return "You already sent your answers. Thank you!";
  if (state === "expired") return "This link has expired.";
  if (state !== "invited" && state !== "started") return "This link is no longer active.";
  return null;
}

async function actionGet(req: Request, body: Record<string, unknown>) {
  const test = await fromToken(req, body);
  if (test instanceof Response) return test;
  return response(req, 200, { view: await publicView(test) });
}

async function actionSave(req: Request, body: Record<string, unknown>) {
  const test = await fromToken(req, body);
  if (test instanceof Response) return test;
  const closed = closedMessage(test.state);
  if (closed) return fail(req, 409, closed);
  const { error } = await admin!.from("behavior_tests").update({ progress: cleanProgress(body.progress), state: "started", started_at: test.started_at || new Date().toISOString() })
    .eq("id", test.id).in("state", ["invited", "started"]);
  if (error) return databaseFailure(req, error);
  if (test.state === "invited") await addEvent(test, "started", "candidate");
  return response(req, 200, { ok: true });
}

/** A finished test: the result goes to the company's copy (the answers are dropped) and the link keeps showing the profile for 7 days. */
async function complete(test: Row, result: BehaviorResult, reusedFrom: string | null): Promise<Row | null> {
  const now = new Date();
  const { data: updated, error } = await admin!.from("behavior_tests").update({
    state: "completed", result, progress: {}, reused_from_completed_at: reusedFrom, completed_at: now.toISOString(),
    started_at: test.started_at || now.toISOString(), notice_at: now.toISOString(),
  }).eq("id", test.id).in("state", ["invited", "started"]).select("*").maybeSingle();
  if (error) throw error;
  if (!updated) return null;
  await admin!.from("behavior_tokens").update({ expires_at: new Date(now.getTime() + VIEW_DAYS_AFTER * DAY).toISOString() }).eq("test_id", test.id);
  return updated;
}

async function actionSubmit(req: Request, body: Record<string, unknown>) {
  const test = await fromToken(req, body);
  if (test instanceof Response) return test;
  const closed = closedMessage(test.state);
  if (closed) return fail(req, 409, closed);
  if (!validOrder(test.item_order)) return fail(req, 409, "This link is no longer active.");
  const answers = checkAnswers(body.answers);
  if (!answers.ok) return fail(req, 400, answers.error);
  const result = resultOf(test.item_order, answers.value);
  let updated: Row | null;
  try { updated = await complete(test, result, null); } catch (error) { return databaseFailure(req, error as { code?: string; message?: string }); }
  if (!updated) return fail(req, 409, "You already sent your answers. Thank you!");
  await addEvent(test, "completed", "candidate");
  // Only with the candidate's consent: Nellio keeps this result for 6 months (a newer one replaces it).
  if (body.keep === true) {
    const now = new Date(updated.completed_at);
    const { error } = await admin!.from("behavior_profiles").upsert({
      email: test.candidate_email, statement_set: STATEMENT_SET, result, completed_at: now.toISOString(),
      expires_at: profileExpiry(now).toISOString(), consented_at: new Date().toISOString(),
    }, { onConflict: "email" });
    if (error) console.error("behavior-test: profile not kept", error.message);
  }
  return response(req, 200, { view: await publicView(updated) });
}

async function actionReuse(req: Request, body: Record<string, unknown>) {
  const test = await fromToken(req, body);
  if (test instanceof Response) return test;
  const closed = closedMessage(test.state);
  if (closed) return fail(req, 409, closed);
  const saved = await savedProfile(test.candidate_email);
  if (!saved) return fail(req, 409, "Your saved profile is no longer available. Please answer the questionnaire.");
  let updated: Row | null;
  try { updated = await complete(test, saved.result, saved.completed_at); } catch (error) { return databaseFailure(req, error as { code?: string; message?: string }); }
  if (!updated) return fail(req, 409, "You already sent your answers. Thank you!");
  await addEvent(test, "reused", "candidate", null, { from: saved.completed_at });
  return response(req, 200, { view: await publicView(updated) });
}

// ---------------------------------------------------------------------------------------------------------------
// Signed-in team
async function authenticate(req: Request): Promise<{ userId: string; userClient: SupabaseClient } | Response> {
  if (!publicKey) return fail(req, 503, "The behavioral profile service is not configured.");
  const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) return fail(req, 401, "Your session expired. Sign in again.");
  const { data, error } = await admin!.auth.getUser(token);
  if (error || !data.user) return fail(req, 401, "Your session expired. Sign in again.");
  const userClient = createClient(projectUrl, publicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userId: data.user.id, userClient };
}

/** The test, only if the person may review the candidates of its workspace (the database policy decides, not this code). */
async function visibleTest(userClient: SupabaseClient, body: Record<string, unknown>): Promise<Row | null> {
  const id = typeof body.testId === "string" && UUID_RE.test(body.testId) ? body.testId : "";
  if (!id) return null;
  const { data, error } = await userClient.from("behavior_tests").select("id").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: full } = await admin!.from("behavior_tests").select("*").eq("id", id).maybeSingle();
  return full;
}

async function actionResend(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const test = await visibleTest(userClient, body);
  if (!test) return fail(req, 404, "The behavioral profile test was not found.");
  if (!(await planActive(test.workspace_id))) return fail(req, 402, "The behavioral profile needs a paid plan.");
  if (test.state === "invited" || test.state === "started") {
    const ok = await mailCandidate(test, "resend", String(Date.now()));
    await addEvent(test, "resent", "recruiter", userId, { emailSent: ok });
    if (!ok) return fail(req, 502, "The e-mail could not be sent. Please try again.");
    return response(req, 200, { test: testRow(test) });
  }
  let id = test.id;
  if (test.state === "blocked") {
    const { data: again } = await admin!.from("behavior_tests").update({ state: "pending", blocked_reason: null, next_at: new Date().toISOString(), sent_by: userId, lease_until: null })
      .eq("id", test.id).eq("state", "blocked").select("*").maybeSingle();
    if (!again) return fail(req, 409, "This test changed meanwhile. Reload and try again.");
    await sendPending(again);
  } else if (test.state === "expired" || test.state === "cancelled") {
    // A new test (only if no other is in play).
    const { data: fresh, error } = await admin!.from("behavior_tests").insert({
      workspace_id: test.workspace_id, flow_id: test.flow_id, candidate_email: test.candidate_email, applicant_id: test.applicant_id,
      company_id: test.company_id, state: "pending", sent_by: userId, next_at: new Date().toISOString(),
    }).select("*").maybeSingle();
    if (error?.code === "23505") return fail(req, 409, "This candidate already has a behavioral profile test in progress.");
    if (error || !fresh) return databaseFailure(req, error || {});
    id = fresh.id;
    await sendPending(fresh);
  } else {
    return fail(req, 409, "This test can no longer be sent.");
  }
  const { data: after } = await admin!.from("behavior_tests").select("*").eq("id", id).maybeSingle();
  return response(req, 200, { test: testRow(after || test) });
}

async function actionCancel(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const test = await visibleTest(userClient, body);
  if (!test) return fail(req, 404, "The behavioral profile test was not found.");
  const { data: updated } = await admin!.from("behavior_tests").update({ state: "cancelled", blocked_reason: null })
    .eq("id", test.id).in("state", OPEN_TEST).select("*").maybeSingle();
  if (!updated) return fail(req, 409, "This test can no longer be cancelled.");
  await addEvent(updated, "cancelled", "recruiter", userId);
  await admin!.from("behavior_tokens").delete().eq("test_id", test.id);
  return response(req, 200, { test: testRow(updated) });
}

// ---------------------------------------------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Method not allowed.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This site is not allowed to use the behavioral profile service.");
  if (!admin) return fail(req, 503, "The behavioral profile service is not configured.");
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(req, 400, "Send a valid request."); }
  if (!body || typeof body !== "object") return fail(req, 400, "Send a valid request.");
  const action = String(body.action || "");
  try {
    if (action === "get") return await actionGet(req, body);
    if (action === "save") return await actionSave(req, body);
    if (action === "submit") return await actionSubmit(req, body);
    if (action === "reuse") return await actionReuse(req, body);
    if (action === "tick") return await actionTick(req);
    if (action === "resend" || action === "cancel") {
      const auth = await authenticate(req);
      if (auth instanceof Response) return auth;
      if (action === "resend") return await actionResend(req, auth.userId, auth.userClient, body);
      return await actionCancel(req, auth.userId, auth.userClient, body);
    }
    return fail(req, 400, "Send a valid request.");
  } catch (error) {
    console.error("behavior-test: unexpected error", error instanceof Error ? error.message : error);
    return fail(req, 500, "Something went wrong. Please try again.");
  }
});
