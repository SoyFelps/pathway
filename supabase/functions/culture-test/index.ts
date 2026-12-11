import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { companyLogoUrl } from "./brand-mail.ts";
import { buildCandidateEmail, buildRaterEmail, type BuiltEmail, emailLanguage, languageOfProfile, multiLine, singleLine } from "./email.ts";
import {
  checkFunnel, cleanProgress, dimensionsOf, EMAIL_RE, fitOf, hashToken, looksLikeToken, newToken, pointsOf, profileExpiry, shuffledIds, STATEMENT_SET, UUID_RE, validScores,
} from "./logic.ts";

// Culture fit test (plano-fit-cultural.md, owner decisions 2026-12-07). No AI: the answers are scored here, in code.
//  * Public page culture.html (no sign-in, only the secret of the link): a CANDIDATE (moved into the Culture Fit column) or a person who
//    DESCRIBES a company's culture (invited by e-mail) answers the same funnel. Opening the page never changes anything; saving does.
//  * Signed-in team: resend / retry / cancel a candidate's test (people who review candidates), invite someone to describe a company's
//    culture or answer it themselves (people who manage companies). A newer answer replaces the company's culture.
//  * tick (woken every 10 seconds by the database, only when something is due): sends the tests, the reminders, and blocks what cannot go.
//  * Saved answers: only when the candidate ticks the consent box before sending, Nellio keeps their ANSWERS (culture_answer_profiles, no
//    company) for 6 months; a later culture test anywhere in Nellio offers "use my previous answers" (scored against THAT company's culture)
//    or "answer again". A reuse never extends the 6 months. Deleted when it expires or on request (culture_answer_profile_erase).
// The browser only READS the tables (database policies); every change goes through here, as service role, after the checks below.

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
const RATER_DAYS = 14;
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
const fail = (req: Request, status: number, message: string, extra: Record<string, unknown> = {}) => response(req, status, { error: message, ...extra });
function databaseFailure(req: Request, error: { code?: string; message?: string }): Response {
  console.error("culture-test: database error", error.code, error.message);
  return fail(req, 500, "Something went wrong. Please try again.");
}

// ---------------------------------------------------------------------------------------------------------------
// Data
async function planActive(workspaceId: string): Promise<boolean> {
  const { data, error } = await admin!.rpc("workspace_has_active_subscription", { p_workspace_id: workspaceId });
  if (error) throw error;
  return data === true;
}

interface Brand { companyName: string; brandLogoUrl: string | null; brandColor: string | null }
async function brandOf(companyId: string | null, workspaceId: string): Promise<Brand> {
  let companyName = "";
  let brandLogoUrl: string | null = null;
  let brandColor: string | null = null;
  if (companyId) {
    const { data: company } = await admin!.from("workspace_companies").select("name,logo_path,primary_color").eq("id", companyId).maybeSingle();
    if (company?.name) companyName = company.name;
    brandLogoUrl = companyLogoUrl(projectUrl, company?.logo_path);
    brandColor = company?.primary_color || null;
  }
  if (!companyName) {
    const { data: workspace } = await admin!.from("workspaces").select("name").eq("id", workspaceId).maybeSingle();
    companyName = workspace?.name || "";
  }
  return { companyName, brandLogoUrl, brandColor };
}

async function testContext(test: Row) {
  const [{ data: flow }, { data: applicant }] = await Promise.all([
    admin!.from("application_flows").select("id,workspace_id,job_title,company_id,interview_language").eq("id", test.flow_id).maybeSingle(),
    admin!.from("applicants").select("candidate_name").eq("flow_id", test.flow_id).ilike("candidate_email", test.candidate_email.replace(/[\\%_]/g, "\\$&")).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const brand = await brandOf(test.company_id || flow?.company_id || null, test.workspace_id);
  return { flow: (flow || {}) as Row, candidateName: String(applicant?.candidate_name || ""), jobTitle: String(flow?.job_title || ""), ...brand };
}

async function addEvent(test: Row, kind: string, actor: "recruiter" | "candidate" | "system", actorUserId: string | null = null, data: Record<string, unknown> = {}) {
  const { error } = await admin!.from("culture_test_events").insert({ test_id: test.id, workspace_id: test.workspace_id, kind, actor, actor_user_id: actorUserId, data });
  if (error) console.error("culture-test: event not saved", error.message);
}

async function mintLink(kind: "candidate" | "rater", id: string, expiresAt: string): Promise<string> {
  const token = newToken();
  const row = kind === "candidate" ? { kind, test_id: id, expires_at: expiresAt } : { kind, rater_id: id, expires_at: expiresAt };
  const { error } = await admin!.from("culture_tokens").insert({ token_hash: await hashToken(token), ...row });
  if (error) throw error;
  return `${APP_URL}culture.html#${token}`;
}

async function sendMail(to: string, mail: BuiltEmail, idempotencyKey: string): Promise<boolean> {
  if (!RESEND_API_KEY) { console.log("culture-test: e-mail skipped, RESEND_API_KEY is not configured."); return false; }
  try {
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `${mail.fromName} <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!result.ok) console.error("culture-test: Resend refused the e-mail", result.status);
    return result.ok;
  } catch (error) {
    console.error("culture-test: e-mail failed", error instanceof Error ? error.message : error);
    return false;
  }
}

async function mailCandidate(test: Row, kind: "invite" | "reminder" | "resend", key: string): Promise<boolean> {
  const ctx = await testContext(test);
  const pageUrl = await mintLink("candidate", test.id, test.expires_at);
  const mail = buildCandidateEmail({
    kind, language: test.language, candidateName: ctx.candidateName, jobTitle: ctx.jobTitle, companyName: ctx.companyName,
    pageUrl, expiresAt: new Date(test.expires_at), brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,
  });
  return await sendMail(test.candidate_email, mail, `culture-${kind}/${test.id}/${key}`);
}

async function personName(userId: string | null): Promise<{ name: string; language: ReturnType<typeof languageOfProfile> }> {
  if (!userId) return { name: "", language: "en" };
  const { data } = await admin!.from("profiles").select("first_name,last_name,ui_language").eq("user_id", userId).maybeSingle();
  return { name: singleLine(`${data?.first_name || ""} ${data?.last_name || ""}`, 120), language: languageOfProfile(data?.ui_language) };
}

async function mailRater(rater: Row, kind: "invite" | "reminder", key: string): Promise<boolean> {
  const brand = await brandOf(rater.company_id, rater.workspace_id);
  const inviter = await personName(rater.invited_by);
  const pageUrl = await mintLink("rater", rater.id, rater.expires_at);
  const mail = buildRaterEmail({
    kind, language: inviter.language, raterName: rater.name, inviterName: inviter.name, companyName: brand.companyName, message: rater.message,
    pageUrl, expiresAt: new Date(rater.expires_at), brandLogoUrl: brand.brandLogoUrl, brandColor: brand.brandColor,
  });
  return await sendMail(rater.email, mail, `culture-rater-${kind}/${rater.id}/${key}`);
}

function testRow(t: Row) {
  return {
    id: t.id, flowId: t.flow_id, email: t.candidate_email, applicantId: t.applicant_id, companyId: t.company_id, state: t.state, blockedReason: t.blocked_reason,
    result: t.result, fitLevel: t.fit_level, reusedFromCompletedAt: t.reused_from_completed_at, language: t.language, invitedAt: t.invited_at, reminderAt: t.reminder_at, startedAt: t.started_at,
    completedAt: t.completed_at, expiresAt: t.expires_at, createdAt: t.created_at,
  };
}
function raterRow(r: Row) {
  return { id: r.id, companyId: r.company_id, name: r.name, email: r.email, state: r.state, roleTitle: r.role_title, invitedBy: r.invited_by, invitedAt: r.invited_at, completedAt: r.completed_at, expiresAt: r.expires_at };
}

// ---------------------------------------------------------------------------------------------------------------
// Sending a test (tick, and "Check again" of a blocked one)
/** Decides whether a pending test can go; if so it fixes the company's culture of today in it and e-mails the candidate. */
async function sendPending(test: Row): Promise<"sent" | "blocked" | "retry"> {
  const ctx = await testContext(test);
  const companyId = ctx.flow.company_id || test.company_id || null;
  let reason: string | null = null;
  let culture: Row | null = null;
  if (!(await planActive(test.workspace_id))) reason = "no_plan";
  else if (!companyId) reason = "no_company";
  else {
    const { data } = await admin!.from("culture_profiles").select("scores,statement_set").eq("company_id", companyId).maybeSingle();
    if (!data || !validScores(data.scores)) reason = "no_culture"; else culture = data;
  }
  if (reason) {
    await admin!.from("culture_tests").update({ state: "blocked", blocked_reason: reason, company_id: companyId, lease_until: null }).eq("id", test.id).eq("state", "pending");
    await addEvent(test, "blocked", "system", null, { reason });
    return "blocked";
  }
  const now = Date.now();
  const expires = new Date(now + CANDIDATE_DAYS * DAY).toISOString();
  const { data: updated } = await admin!.from("culture_tests").update({
    state: "invited", blocked_reason: null, company_id: companyId, statement_set: STATEMENT_SET, item_order: shuffledIds(), progress: {},
    company_scores: culture!.scores, language: emailLanguage(ctx.flow.interview_language), invited_at: new Date(now).toISOString(),
    reminder_at: null, expires_at: expires, lease_until: null,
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
  const { data: due } = await admin!.from("culture_tests").select("*").eq("state", "pending").lte("next_at", now).or(`lease_until.is.null,lease_until.lt.${now}`).limit(25);
  for (const test of (due || []).filter((row) => !frozen.has(row.workspace_id))) {
    const { data: claimed } = await admin!.from("culture_tests").update({ lease_until: new Date(Date.now() + 60_000).toISOString(), attempts: (test.attempts || 0) + 1 })
      .eq("id", test.id).eq("state", "pending").or(`lease_until.is.null,lease_until.lt.${now}`).select("*").maybeSingle();
    if (!claimed) continue;
    try {
      if (await sendPending(claimed) === "sent") sent++;
    } catch (error) {
      console.error("culture-test: send failed", error instanceof Error ? error.message : error);
      await admin!.from("culture_tests").update({ lease_until: null, next_at: new Date(Date.now() + Math.min(30, 2 ** (claimed.attempts || 1)) * 60_000).toISOString() }).eq("id", claimed.id).eq("state", "pending");
    }
  }
  // 2. Candidate reminders: day 4 of 7, only to people who have not started.
  const { data: late } = await admin!.from("culture_tests").select("*").eq("state", "invited").is("reminder_at", null).lte("invited_at", new Date(Date.now() - 3 * DAY).toISOString()).gt("expires_at", now).limit(25);
  for (const test of (late || []).filter((row) => !frozen.has(row.workspace_id))) {
    const { data: claimed } = await admin!.from("culture_tests").update({ reminder_at: new Date().toISOString() }).eq("id", test.id).eq("state", "invited").is("reminder_at", null).select("*").maybeSingle();
    if (!claimed) continue;
    if (await mailCandidate(claimed, "reminder", "1")) { reminders++; await addEvent(claimed, "reminder", "system"); }
  }
  // 3. Reminders to people describing a culture: day 7 of 14, only if they have not started.
  const { data: raters } = await admin!.from("culture_raters").select("*").eq("state", "invited").is("reminder_at", null).lte("invited_at", new Date(Date.now() - 7 * DAY).toISOString()).gt("expires_at", now).limit(25);
  for (const rater of (raters || []).filter((row) => !frozen.has(row.workspace_id))) {
    const { data: claimed } = await admin!.from("culture_raters").update({ reminder_at: new Date().toISOString() }).eq("id", rater.id).eq("state", "invited").is("reminder_at", null).select("*").maybeSingle();
    if (claimed && await mailRater(claimed, "reminder", "1")) reminders++;
  }
  return response(req, 200, { sent, reminders });
}

// ---------------------------------------------------------------------------------------------------------------
// Public page (the secret of the link)
type Found = { kind: "candidate"; test: Row } | { kind: "rater"; rater: Row };
async function fromToken(req: Request, body: Record<string, unknown>): Promise<Found | Response> {
  if (!looksLikeToken(body.token)) return fail(req, 404, "This link was not found.");
  const { data: token } = await admin!.from("culture_tokens").select("*").eq("token_hash", await hashToken(body.token)).maybeSingle();
  if (!token) return fail(req, 404, "This link was not found.");
  if (Date.parse(token.expires_at) < Date.now()) return fail(req, 410, "This link has expired.");
  if (token.kind === "candidate") {
    const { data: test } = await admin!.from("culture_tests").select("*").eq("id", token.test_id).maybeSingle();
    return test ? { kind: "candidate", test } : fail(req, 404, "This link was not found.");
  }
  const { data: rater } = await admin!.from("culture_raters").select("*").eq("id", token.rater_id).maybeSingle();
  return rater ? { kind: "rater", rater } : fail(req, 404, "This link was not found.");
}

/** The candidate's saved answers, if still valid (6 months from the questionnaire they came from) and from the same set of statements. */
async function savedAnswers(email: string): Promise<Row | null> {
  const { data } = await admin!.from("culture_answer_profiles").select("*").eq("email", email).gt("expires_at", new Date().toISOString()).maybeSingle();
  return data && data.statement_set === STATEMENT_SET && checkFunnel(data.answers).ok ? data : null;
}

async function publicView(found: Found) {
  if (found.kind === "candidate") {
    const t = found.test;
    const ctx = await testContext(t);
    const open = t.state === "invited" || t.state === "started";
    const previous = open ? await savedAnswers(t.candidate_email) : null;
    return {
      // the candidate's own saved answers (only to the holder of a link sent to that e-mail): the date and their 3 most important statements
      previous: previous ? { completedAt: previous.completed_at, top: previous.answers.most3 } : null,
      reusedFromCompletedAt: t.reused_from_completed_at,
      kind: "candidate", state: t.state, language: t.language || "en", candidateName: ctx.candidateName, jobTitle: ctx.jobTitle,
      companyName: ctx.companyName, brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,
      itemOrder: t.item_order || [], progress: t.state === "completed" ? {} : (t.progress || {}), expiresAt: t.expires_at,
    };
  }
  const r = found.rater;
  const brand = await brandOf(r.company_id, r.workspace_id);
  const inviter = await personName(r.invited_by);
  return {
    kind: "rater", state: r.state, language: inviter.language, raterName: r.name, roleTitle: r.role_title || "", companyName: brand.companyName,
    brandLogoUrl: brand.brandLogoUrl, brandColor: brand.brandColor, itemOrder: r.item_order || [], progress: r.state === "completed" ? {} : (r.progress || {}), expiresAt: r.expires_at,
  };
}

function closedMessage(state: string, kind: "candidate" | "rater"): string | null {
  if (state === "completed") return kind === "candidate" ? "You already sent your answers. Thank you!" : "This culture was already described. Thank you!";
  if (state === "expired") return "This link has expired.";
  if (state === "cancelled") return "This link is no longer active.";
  if (kind === "candidate" && state !== "invited" && state !== "started") return "This link is no longer active.";
  return null;
}

async function actionGet(req: Request, body: Record<string, unknown>) {
  const found = await fromToken(req, body);
  if (found instanceof Response) return found;
  return response(req, 200, { view: await publicView(found) });
}

async function actionSave(req: Request, body: Record<string, unknown>) {
  const found = await fromToken(req, body);
  if (found instanceof Response) return found;
  const row = found.kind === "candidate" ? found.test : found.rater;
  const closed = closedMessage(row.state, found.kind);
  if (closed) return fail(req, 409, closed);
  const progress = cleanProgress(body.progress);
  const patch: Row = { progress, state: "started", started_at: row.started_at || new Date().toISOString() };
  if (found.kind === "rater" && typeof body.roleTitle === "string") patch.role_title = singleLine(body.roleTitle, 120) || null;
  const table = found.kind === "candidate" ? "culture_tests" : "culture_raters";
  const { error } = await admin!.from(table).update(patch).eq("id", row.id).in("state", ["invited", "started"]);
  if (error) return databaseFailure(req, error);
  if (found.kind === "candidate" && row.state === "invited") await addEvent(row, "started", "candidate");
  return response(req, 200, { ok: true });
}

/** The culture of a company becomes these answers (a newer answer replaces the older one). Tests blocked for lack of a culture go out. */
async function saveCulture(row: { workspaceId: string; companyId: string }, funnel: ReturnType<typeof checkFunnel> & { ok: true }, who: Row) {
  const scores = pointsOf(funnel.value);
  const { error } = await admin!.from("culture_profiles").upsert({
    workspace_id: row.workspaceId, company_id: row.companyId, statement_set: STATEMENT_SET, scores, dimensions: dimensionsOf(scores),
    answered_by_name: who.name || null, answered_by_role: who.role || null, answered_by_email: who.email || null, answered_by_user_id: who.userId || null,
    answered_at: new Date().toISOString(),
  }, { onConflict: "company_id" });
  if (error) throw error;
  await admin!.from("culture_tests").update({ state: "pending", blocked_reason: null, next_at: new Date().toISOString() })
    .eq("company_id", row.companyId).eq("state", "blocked").eq("blocked_reason", "no_culture");
  // tests of jobs of this company that were blocked before the job had the company set keep their own reason; nothing else changes
}

async function actionSubmit(req: Request, body: Record<string, unknown>) {
  const found = await fromToken(req, body);
  if (found instanceof Response) return found;
  const row = found.kind === "candidate" ? found.test : found.rater;
  const closed = closedMessage(row.state, found.kind);
  if (closed) return fail(req, 409, closed);
  const funnel = checkFunnel(body.answers);
  if (!funnel.ok) return fail(req, 400, funnel.error);
  const now = new Date().toISOString();
  if (found.kind === "candidate") {
    const test = found.test;
    if (!validScores(test.company_scores)) return fail(req, 409, "This link is no longer active.");
    const fit = fitOf(test.company_scores, funnel.value);
    const { data: updated, error } = await admin!.from("culture_tests").update({
      state: "completed", answers: funnel.value, progress: {}, result: fit.result, fit_score: fit.score, fit_level: fit.level,
      completed_at: now, started_at: test.started_at || now, notice_at: now,
    }).eq("id", test.id).in("state", ["invited", "started"]).select("id").maybeSingle();
    if (error) return databaseFailure(req, error);
    if (!updated) return fail(req, 409, "You already sent your answers. Thank you!");
    await addEvent(test, "completed", "candidate");
    await admin!.from("culture_tokens").delete().eq("test_id", test.id);
    // Only with the candidate's consent: Nellio keeps these answers for 6 months (a newer answer replaces the older one).
    if (body.keep === true) {
      const { error: keepError } = await admin!.from("culture_answer_profiles").upsert({
        email: test.candidate_email, statement_set: STATEMENT_SET, answers: funnel.value, completed_at: now,
        expires_at: profileExpiry(new Date(now)).toISOString(), consented_at: new Date().toISOString(),
      }, { onConflict: "email" });
      if (keepError) console.error("culture-test: answers not kept", keepError.message);
    }
    return response(req, 200, { done: true });
  }
  const rater = found.rater;
  const role = typeof body.roleTitle === "string" ? singleLine(body.roleTitle, 120) : (rater.role_title || "");
  const { data: claimed, error } = await admin!.from("culture_raters").update({ state: "completed", completed_at: now, progress: {}, role_title: role || null })
    .eq("id", rater.id).in("state", ["invited", "started"]).select("*").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!claimed) return fail(req, 409, "This culture was already described. Thank you!");
  try {
    await saveCulture({ workspaceId: rater.workspace_id, companyId: rater.company_id }, funnel, { name: rater.name, role, email: rater.email });
  } catch (saveError) {
    await admin!.from("culture_raters").update({ state: "started", completed_at: null }).eq("id", rater.id);
    return databaseFailure(req, saveError as { code?: string; message?: string });
  }
  await admin!.from("culture_tokens").delete().eq("rater_id", rater.id);
  return response(req, 200, { done: true });
}

/** The candidate uses the answers kept in Nellio: scored against THIS test's culture. The saved copy is not renewed. */
async function actionReuse(req: Request, body: Record<string, unknown>) {
  const found = await fromToken(req, body);
  if (found instanceof Response) return found;
  if (found.kind !== "candidate") return fail(req, 404, "This link was not found.");
  const test = found.test;
  const closed = closedMessage(test.state, "candidate");
  if (closed) return fail(req, 409, closed);
  if (!validScores(test.company_scores)) return fail(req, 409, "This link is no longer active.");
  const saved = await savedAnswers(test.candidate_email);
  if (!saved) return fail(req, 409, "Your saved answers are no longer available. Please answer the questionnaire.");
  const funnel = checkFunnel(saved.answers);
  if (!funnel.ok) return fail(req, 409, "Your saved answers are no longer available. Please answer the questionnaire.");
  const fit = fitOf(test.company_scores, funnel.value);
  const now = new Date().toISOString();
  const { data: updated, error } = await admin!.from("culture_tests").update({
    state: "completed", answers: funnel.value, progress: {}, result: fit.result, fit_score: fit.score, fit_level: fit.level,
    reused_from_completed_at: saved.completed_at, completed_at: now, started_at: test.started_at || now, notice_at: now,
  }).eq("id", test.id).in("state", ["invited", "started"]).select("id").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!updated) return fail(req, 409, "You already sent your answers. Thank you!");
  await addEvent(test, "reused", "candidate", null, { from: saved.completed_at });
  await admin!.from("culture_tokens").delete().eq("test_id", test.id);
  return response(req, 200, { done: true });
}

// ---------------------------------------------------------------------------------------------------------------
// Signed-in team
async function authenticate(req: Request): Promise<{ userId: string; userClient: SupabaseClient } | Response> {
  if (!publicKey) return fail(req, 503, "The culture fit service is not configured.");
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
  const { data, error } = await userClient.from("culture_tests").select("id").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: full } = await admin!.from("culture_tests").select("*").eq("id", id).maybeSingle();
  return full;
}

/** The company, only if the person manages companies in its workspace. */
async function managedCompany(userClient: SupabaseClient, companyId: unknown): Promise<Row | null> {
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return null;
  const { data: company } = await admin!.from("workspace_companies").select("id,workspace_id,name").eq("id", companyId).maybeSingle();
  if (!company) return null;
  const { data: allowed, error } = await userClient.rpc("workspace_user_has_permission", { p_workspace_id: company.workspace_id, p_permission: "companies" });
  if (error) throw error;
  return allowed === true ? company : null;
}

async function actionResend(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const test = await visibleTest(userClient, body);
  if (!test) return fail(req, 404, "The culture fit test was not found.");
  if (!(await planActive(test.workspace_id))) return fail(req, 402, "Culture fit needs a paid plan.");
  if (test.state === "invited" || test.state === "started") {
    const ok = await mailCandidate(test, "resend", String(Date.now()));
    await addEvent(test, "resent", "recruiter", userId, { emailSent: ok });
    if (!ok) return fail(req, 502, "The e-mail could not be sent. Please try again.");
    return response(req, 200, { test: testRow(test) });
  }
  // A blocked test is checked again now; an expired or cancelled one becomes a new test (only if no other is in play).
  if (test.state === "blocked") {
    const { data: again } = await admin!.from("culture_tests").update({ state: "pending", blocked_reason: null, next_at: new Date().toISOString(), sent_by: userId, lease_until: null })
      .eq("id", test.id).eq("state", "blocked").select("*").maybeSingle();
    if (!again) return fail(req, 409, "This test changed meanwhile. Reload and try again.");
    await sendPending(again);
  } else if (test.state === "expired" || test.state === "cancelled") {
    const { data: fresh, error } = await admin!.from("culture_tests").insert({
      workspace_id: test.workspace_id, flow_id: test.flow_id, candidate_email: test.candidate_email, applicant_id: test.applicant_id,
      company_id: test.company_id, state: "pending", sent_by: userId, next_at: new Date().toISOString(),
    }).select("*").maybeSingle();
    if (error?.code === "23505") return fail(req, 409, "This candidate already has a culture fit test in progress.");
    if (error || !fresh) return databaseFailure(req, error || {});
    await sendPending(fresh);
    const { data: after } = await admin!.from("culture_tests").select("*").eq("id", fresh.id).maybeSingle();
    return response(req, 200, { test: testRow(after || fresh) });
  } else {
    return fail(req, 409, "This test can no longer be sent.");
  }
  const { data: after } = await admin!.from("culture_tests").select("*").eq("id", test.id).maybeSingle();
  return response(req, 200, { test: testRow(after || test) });
}

async function actionCancel(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const test = await visibleTest(userClient, body);
  if (!test) return fail(req, 404, "The culture fit test was not found.");
  const { data: updated } = await admin!.from("culture_tests").update({ state: "cancelled", blocked_reason: null })
    .eq("id", test.id).in("state", OPEN_TEST).select("*").maybeSingle();
  if (!updated) return fail(req, 409, "This test can no longer be cancelled.");
  await addEvent(updated, "cancelled", "recruiter", userId);
  await admin!.from("culture_tokens").delete().eq("test_id", test.id);
  return response(req, 200, { test: testRow(updated) });
}

async function actionInviteRater(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const company = await managedCompany(userClient, body.companyId);
  if (!company) return fail(req, 404, "The company was not found.");
  if (!(await planActive(company.workspace_id))) return fail(req, 402, "Culture fit needs a paid plan.");
  const name = singleLine(body.name, 120);
  const email = singleLine(body.email, 254).toLowerCase();
  if (!name) return fail(req, 400, "Write the name of the person.");
  if (!EMAIL_RE.test(email)) return fail(req, 400, "Write a valid e-mail address.");
  const message = multiLine(body.message, 1000) || null;
  // Only one invitation in play per company: a new one replaces the previous one.
  await admin!.from("culture_raters").update({ state: "cancelled" }).eq("company_id", company.id).in("state", ["invited", "started"]);
  const { data: rater, error } = await admin!.from("culture_raters").insert({
    workspace_id: company.workspace_id, company_id: company.id, name, email, message, invited_by: userId,
    item_order: shuffledIds(), expires_at: new Date(Date.now() + RATER_DAYS * DAY).toISOString(),
  }).select("*").maybeSingle();
  if (error || !rater) return databaseFailure(req, error || {});
  const ok = await mailRater(rater, "invite", "1");
  return response(req, 200, ok ? { rater: raterRow(rater), emailSent: true } : { rater: raterRow(rater), emailSent: false, warning: "The invitation was saved, but the e-mail could not be sent. Use Re-send e-mail to try again." });
}

async function raterFor(userClient: SupabaseClient, body: Record<string, unknown>): Promise<Row | null> {
  const id = typeof body.raterId === "string" && UUID_RE.test(body.raterId) ? body.raterId : "";
  if (!id) return null;
  const { data: rater } = await admin!.from("culture_raters").select("*").eq("id", id).maybeSingle();
  if (!rater) return null;
  return (await managedCompany(userClient, rater.company_id)) ? rater : null;
}

async function actionResendRater(req: Request, userClient: SupabaseClient, body: Record<string, unknown>) {
  const rater = await raterFor(userClient, body);
  if (!rater) return fail(req, 404, "The invitation was not found.");
  if (rater.state !== "invited" && rater.state !== "started") return fail(req, 409, "This invitation is no longer active.");
  if (!(await mailRater(rater, "invite", String(Date.now())))) return fail(req, 502, "The e-mail could not be sent. Please try again.");
  return response(req, 200, { rater: raterRow(rater) });
}

async function actionCancelRater(req: Request, userClient: SupabaseClient, body: Record<string, unknown>) {
  const rater = await raterFor(userClient, body);
  if (!rater) return fail(req, 404, "The invitation was not found.");
  const { data: updated } = await admin!.from("culture_raters").update({ state: "cancelled" }).eq("id", rater.id).in("state", ["invited", "started"]).select("*").maybeSingle();
  if (!updated) return fail(req, 409, "This invitation is no longer active.");
  await admin!.from("culture_tokens").delete().eq("rater_id", rater.id);
  return response(req, 200, { rater: raterRow(updated) });
}

async function actionAnswerNow(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const company = await managedCompany(userClient, body.companyId);
  if (!company) return fail(req, 404, "The company was not found.");
  if (!(await planActive(company.workspace_id))) return fail(req, 402, "Culture fit needs a paid plan.");
  const funnel = checkFunnel(body.answers);
  if (!funnel.ok) return fail(req, 400, funnel.error);
  const me = await personName(userId);
  const { data: user } = await admin!.auth.admin.getUserById(userId);
  try {
    await saveCulture({ workspaceId: company.workspace_id, companyId: company.id }, funnel, { name: me.name || user?.user?.email || "", role: singleLine(body.roleTitle, 120), email: user?.user?.email || "", userId });
  } catch (error) {
    return databaseFailure(req, error as { code?: string; message?: string });
  }
  const { data: profile } = await admin!.from("culture_profiles").select("*").eq("company_id", company.id).maybeSingle();
  return response(req, 200, { profile });
}

// ---------------------------------------------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Method not allowed.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This site is not allowed to use the culture fit service.");
  if (!admin) return fail(req, 503, "The culture fit service is not configured.");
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
    const signedIn = ["resend", "cancel", "inviteRater", "resendRater", "cancelRater", "answerNow"];
    if (signedIn.includes(action)) {
      const auth = await authenticate(req);
      if (auth instanceof Response) return auth;
      if (action === "resend") return await actionResend(req, auth.userId, auth.userClient, body);
      if (action === "cancel") return await actionCancel(req, auth.userId, auth.userClient, body);
      if (action === "inviteRater") return await actionInviteRater(req, auth.userId, auth.userClient, body);
      if (action === "resendRater") return await actionResendRater(req, auth.userClient, body);
      if (action === "cancelRater") return await actionCancelRater(req, auth.userClient, body);
      return await actionAnswerNow(req, auth.userId, auth.userClient, body);
    }
    return fail(req, 400, "Send a valid request.");
  } catch (error) {
    console.error("culture-test: unexpected error", error instanceof Error ? error.message : error);
    return fail(req, 500, "Something went wrong. Please try again.");
  }
});
