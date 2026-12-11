import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { companyLogoUrl } from "./brand-mail.ts";
import { buildIcs,googleCalendarUrl, outlookCalendarUrl, type CalendarEvent } from "./calendar.ts";
import {
  buildCandidateEmail, buildRecruiterEmail, emailLanguage, formatWhen, languageOfProfile, singleLine,
  type BuiltEmail, type CandidateEmailKind, type InterviewDetails, type RecruiterEmailKind,
} from "./email.ts";
import {
  eventTitle, hashToken, isRepeat, looksLikeToken, newToken, OPEN_STATES, parseAnswer, parseResultInput, parseScheduleInput, stateAfter, UUID_RE,
} from "./logic.ts";

// Human interviews (the "Interview" column): the recruiter schedules, edits, cancels and re-sends the invitation (signed in); the
// candidate opens the answer page from the e-mail and confirms, declines or asks for another time (no sign-in, only the secret of the
// link); every 5 minutes the database wakes the "tick" action, which sends the 24 h, 2 h and 10 min reminders to confirmed interviews.
// The browser only READS the interviews (database policies); every change goes through here, as service role, after the checks below.
// Plan: D:\Pathway\plano-entrevistas.md.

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
/** A link of a Nellio meeting room (same rule as the app and the meetings function). */
const NELLIO_ROOM_LINK = /\/(meeting\.html|lab\/room\.html)#[A-Za-z0-9_-]{20,}$/;
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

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

/** A rule of the database (errcode 22023) is shown as it is; anything else is logged and hidden behind a generic message. */
function databaseFailure(req: Request, error: { code?: string; message?: string }): Response {
  if (error.code === "22023" && error.message) return fail(req, 422, error.message);
  console.error("interviews: database error", error.code, error.message);
  return fail(req, 500, "Something went wrong. Please try again.");
}

// ---------------------------------------------------------------------------------------------------------------
// Data
async function loadContext(id: string) {
  const { data: iv, error } = await admin!.from("candidate_interviews").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!iv) return null;
  const [flowResult, workspaceResult, applicantResult] = await Promise.all([
    admin!.from("application_flows").select("id,workspace_id,job_title,company_id,interview_language,responsible_user_ids").eq("id", iv.flow_id).maybeSingle(),
    admin!.from("workspaces").select("id,name,owner_id").eq("id", iv.workspace_id).maybeSingle(),
    admin!.from("applicants").select("candidate_name").eq("flow_id", iv.flow_id).ilike("candidate_email", iv.candidate_email.replace(/[\\%_]/g, "\\$&")).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const flow: Row = flowResult.data || {};
  const workspace: Row = workspaceResult.data || {};
  let companyName = workspace.name || "";
  let brandLogoUrl: string | null = null;
  let brandColor: string | null = null;
  if (flow.company_id) {
    const { data: company } = await admin!.from("workspace_companies").select("name,logo_path,primary_color").eq("id", flow.company_id).maybeSingle();
    if (company?.name) companyName = company.name;
    brandLogoUrl = companyLogoUrl(projectUrl, company?.logo_path);
    brandColor = company?.primary_color || null;
  }
  return {
    iv: iv as Row,
    flow,
    workspace,
    language: emailLanguage(flow.interview_language),
    jobTitle: String(flow.job_title || ""),
    companyName: String(companyName || ""),
    brandLogoUrl,
    brandColor,
    candidateName: String(applicantResult.data?.candidate_name || ""),
  };
}
type Context = NonNullable<Awaited<ReturnType<typeof loadContext>>>;

/** The details shown in an e-mail or a calendar entry. `team`: for the hiring team, a Nellio room gives its TEAM link (2026-11-25), so
    someone of the team who opens it is the team even in a browser without Nellio; the candidate always gets the candidate link. */
function detailsOf(iv: Row, team = false): InterviewDetails {
  return {
    kind: iv.kind, startsAt: new Date(iv.starts_at), durationMinutes: iv.duration_minutes, timeZone: iv.time_zone,
    meetingLink: team && iv.team_meeting_link ? iv.team_meeting_link : iv.meeting_link, address: iv.address, notes: iv.notes,
  };
}

/** Null while the interview has no date (it is still waiting to be scheduled). */
function detailsOrNull(iv: Row, team = false): InterviewDetails | null {
  return iv.starts_at ? detailsOf(iv, team) : null;
}

/** The team link of the Nellio room whose CANDIDATE link is in meeting_link (null for any other link). */
async function teamLinkFor(iv: Row): Promise<string | null> {
  const link = String(iv.meeting_link || "");
  if (iv.kind !== "online" || !NELLIO_ROOM_LINK.test(link)) return null;
  const { data: room } = await admin!.from("meeting_rooms").select("secret_hash,team_link").eq("interview_id", iv.id).maybeSingle();
  if (!room?.team_link || await hashToken(link.slice(link.lastIndexOf("#") + 1)) !== room.secret_hash) return null;
  return room.team_link;
}

function calendarEventOf(ctx: Context, team = false): CalendarEvent {
  const iv = ctx.iv;
  const d = detailsOf(iv, team);
  const lines = [formatWhen(d.startsAt, d.durationMinutes, d.timeZone, ctx.language)];
  if (iv.notes) lines.push(String(iv.notes));
  return {
    uid: iv.id, sequence: iv.sequence, startsAt: d.startsAt, durationMinutes: d.durationMinutes,
    title: eventTitle(ctx.language, singleLine(ctx.jobTitle, 120), singleLine(ctx.companyName, 80)),
    description: lines.join("\n"), location: (d.kind === "online" ? d.meetingLink : d.address) || undefined,
  };
}

async function planActive(workspaceId: string): Promise<boolean> {
  const { data, error } = await admin!.rpc("workspace_has_active_subscription", { p_workspace_id: workspaceId });
  if (error) throw error;
  return data === true;
}

async function addEvent(iv: Row, kind: string, actor: "recruiter" | "candidate" | "system", actorUserId: string | null = null, data: Record<string, unknown> = {}) {
  const { error } = await admin!.from("candidate_interview_events").insert({ interview_id: iv.id, workspace_id: iv.workspace_id, kind, actor, actor_user_id: actorUserId, data });
  if (error) console.error("interviews: event not saved", error.message);
}

async function recentEvents(interviewId: string, kinds: string[], minutes: number): Promise<number> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { count } = await admin!.from("candidate_interview_events").select("id", { count: "exact", head: true }).eq("interview_id", interviewId).in("kind", kinds).gte("created_at", since);
  return count ?? 0;
}

/** Mints a new secret for the interview and returns the page address that carries it. Earlier links keep working until they expire. */
async function mintLink(iv: Row): Promise<string> {
  const token = newToken();
  const expires = new Date(Date.parse(iv.starts_at) + 7 * 24 * 3600_000).toISOString();
  const { error } = await admin!.from("candidate_interview_tokens").insert({ interview_id: iv.id, token_hash: await hashToken(token), expires_at: expires });
  if (error) throw error;
  return `${APP_URL}interview.html#${token}`;
}

async function refreshTokenExpiry(iv: Row) {
  const expires = new Date(Date.parse(iv.starts_at) + 7 * 24 * 3600_000).toISOString();
  await admin!.from("candidate_interview_tokens").update({ expires_at: expires }).eq("interview_id", iv.id);
}

// ---------------------------------------------------------------------------------------------------------------
// E-mail
async function sendMail(to: string, mail: BuiltEmail, idempotencyKey: string): Promise<boolean> {
  if (!RESEND_API_KEY) { console.log("interviews: e-mail skipped, RESEND_API_KEY is not configured."); return false; }
  try {
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `${mail.fromName} <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!result.ok) console.error("interviews: Resend refused the e-mail", result.status);
    return result.ok;
  } catch (error) {
    console.error("interviews: e-mail failed", error instanceof Error ? error.message : error);
    return false;
  }
}

async function sendToCandidate(ctx: Context, kind: CandidateEmailKind, keySuffix: string): Promise<boolean> {
  // A cancellation has no button, so it needs no new secret.
  const pageUrl = kind === "cancel" ? APP_URL : await mintLink(ctx.iv);
  const mail = buildCandidateEmail({
    kind, language: ctx.language, candidateName: ctx.candidateName, jobTitle: ctx.jobTitle, companyName: ctx.companyName,
    interview: detailsOf(ctx.iv), pageUrl, brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,
    // a Nellio meeting room with the transcription on: the candidate is told before (they accept or refuse when entering the room)
    transcribed: ctx.iv.kind === "online" && ctx.iv.transcription_enabled !== false && NELLIO_ROOM_LINK.test(String(ctx.iv.meeting_link || "")),
  });
  return await sendMail(ctx.iv.candidate_email, mail, `interview-${kind}/${ctx.iv.id}/${keySuffix}`);
}

/** The people who hear about the answers: the responsible people chosen for the interview; when none were chosen, who scheduled it plus the people responsible for the job (the owner when nobody is named). */
async function recruiterRecipients(ctx: Context): Promise<Array<{ email: string; language: ReturnType<typeof languageOfProfile> }>> {
  const ids = new Set<string>();
  if (Array.isArray(ctx.iv.responsible_user_ids) && ctx.iv.responsible_user_ids.length) {
    for (const id of ctx.iv.responsible_user_ids) ids.add(id);
  } else {
    if (ctx.iv.scheduled_by) ids.add(ctx.iv.scheduled_by);
    for (const id of ctx.flow.responsible_user_ids || []) ids.add(id);
    if (!ids.size && ctx.workspace.owner_id) ids.add(ctx.workspace.owner_id);
  }
  const { data: profiles } = await admin!.from("profiles").select("user_id,ui_language").in("user_id", [...ids]);
  const out: Array<{ email: string; language: ReturnType<typeof languageOfProfile> }> = [];
  for (const id of ids) {
    const { data } = await admin!.auth.admin.getUserById(id);
    const email = data?.user?.email;
    if (!email) continue;
    out.push({ email, language: languageOfProfile(profiles?.find((p: Row) => p.user_id === id)?.ui_language) });
  }
  return out;
}

async function notifyRecruiters(ctx: Context, kind: RecruiterEmailKind, keySuffix: string, extra: { message?: string | null; suggestedTimes?: string[]; joinUrl?: string | null } = {}) {
  try {
    const base = calendarEventOf(ctx, true);
    const who = singleLine(ctx.candidateName, 120) || ctx.iv.candidate_email;
    for (const person of await recruiterRecipients(ctx)) {
      // In the recruiter's own calendar the entry names the candidate (the candidate's entry names the company).
      const event: CalendarEvent = {
        ...base, title: eventTitle(person.language, singleLine(ctx.jobTitle, 120), who),
        description: [`${who} (${ctx.iv.candidate_email})`, base.description].filter(Boolean).join("\n"),
      };
      const mail = buildRecruiterEmail({
        kind, language: person.language, candidateName: ctx.candidateName, candidateEmail: ctx.iv.candidate_email, jobTitle: ctx.jobTitle, companyName: ctx.companyName,
        interview: detailsOf(ctx.iv, true), message: extra.message, suggestedTimes: extra.suggestedTimes, appUrl: `${APP_URL}#applicants`,
        calendarLinks: kind === "confirmed" ? { google: googleCalendarUrl(event), outlook: outlookCalendarUrl(event) } : undefined,
        joinUrl: extra.joinUrl,
      });
      await sendMail(person.email, mail, `interview-recruiter-${kind}/${ctx.iv.id}/${keySuffix}/${person.email}`);
    }
  } catch (error) {
    console.error("interviews: recruiter e-mail failed", error instanceof Error ? error.message : error);
  }
}

/** The people newly INCLUDED in the responsible people of an interview (not who made the change) get a bell notice and an e-mail. */
async function notifyNewResponsibles(ctx: Context, before: string[], after: string[], actorId: string) {
  try {
    const had = new Set(before);
    const added = [...new Set(after)].filter((id) => !had.has(id) && id !== actorId);
    if (!added.length) return;
    const now = new Date().toISOString();
    await admin!.from("candidate_interview_assignments").upsert(
      added.map((user_id) => ({ interview_id: ctx.iv.id, user_id, workspace_id: ctx.iv.workspace_id, assigned_at: now, seen_at: null })),
      { onConflict: "interview_id,user_id" },
    );
    const { data: profiles } = await admin!.from("profiles").select("user_id,ui_language").in("user_id", added);
    for (const id of added) {
      const { data } = await admin!.auth.admin.getUserById(id);
      const email = data?.user?.email;
      if (!email) continue;
      const language = languageOfProfile(profiles?.find((p: Row) => p.user_id === id)?.ui_language);
      const mail = buildRecruiterEmail({
        kind: "assigned", language, candidateName: ctx.candidateName, candidateEmail: ctx.iv.candidate_email, jobTitle: ctx.jobTitle, companyName: ctx.companyName,
        interview: detailsOrNull(ctx.iv, true), appUrl: `${APP_URL}#applicants`,
      });
      await sendMail(email, mail, `interview-recruiter-assigned/${ctx.iv.id}/${Date.parse(now)}/${email}`);
    }
  } catch (error) {
    console.error("interviews: new responsibles were not notified", error instanceof Error ? error.message : error);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Views
function recruiterRow(iv: Row) {
  return {
    id: iv.id, flowId: iv.flow_id, email: iv.candidate_email, state: iv.state, kind: iv.kind, localStart: iv.local_start ? String(iv.local_start).slice(0, 16).replace(" ", "T") : null,
    timeZone: iv.time_zone, startsAt: iv.starts_at, durationMinutes: iv.duration_minutes, meetingLink: iv.meeting_link, address: iv.address, notes: iv.notes,
    sequence: iv.sequence, responseNote: iv.response_note, proposedTimes: iv.proposed_times || [], invitedAt: iv.invited_at, respondedAt: iv.responded_at,
    responsibleIds: iv.responsible_user_ids || [],
    resultReason: iv.result_reason ?? null, resultImpression: iv.result_impression ?? null, resultRecommended: iv.result_recommended ?? null,
    resultNotes: iv.result_notes ?? null, resultAt: iv.result_at ?? null, resultBy: iv.result_by ?? null,
    roomOpenedAt: iv.room_opened_at ?? null,
    transcriptionEnabled: iv.transcription_enabled !== false, minutesEnabled: iv.minutes_enabled !== false, teamMeetingLink: iv.team_meeting_link ?? null,
  };
}

/** What the answer page shows. Never the e-mail address of the candidate, and the meeting details only while the interview is on. */
function candidateView(ctx: Context) {
  const iv = ctx.iv;
  const on = (OPEN_STATES as readonly string[]).includes(iv.state);
  const startsAt = new Date(iv.starts_at);
  const limit = new Date(startsAt.getTime() + 30 * 24 * 3600_000);
  const event = calendarEventOf(ctx);
  return {
    state: iv.state, language: ctx.language, candidateName: ctx.candidateName, jobTitle: ctx.jobTitle, companyName: ctx.companyName,
    brandLogoUrl: ctx.brandLogoUrl, brandColor: ctx.brandColor,
    kind: iv.kind, startsAt: iv.starts_at, timeZone: iv.time_zone, durationMinutes: iv.duration_minutes,
    when: formatWhen(startsAt, iv.duration_minutes, iv.time_zone, ctx.language),
    meetingLink: on ? iv.meeting_link : null, address: on ? iv.address : null, notes: on ? iv.notes : null,
    canRespond: on && startsAt.getTime() > Date.now(),
    // Once the candidate said "cannot attend" or asked for another time, the answer is with the hiring team: no buttons and no calendar until a new invitation arrives (owner decisions, 2026-11-19).
    canChange: on && iv.state !== "reschedule_requested" && iv.state !== "declined" && startsAt.getTime() > Date.now(),
    responseNote: iv.response_note, proposedTimes: iv.proposed_times || [],
    suggestUntil: limit.toISOString(),
    suggestUntilDate: new Intl.DateTimeFormat("en-CA", { timeZone: iv.time_zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(limit),
    calendar: (iv.state === "invited" || iv.state === "confirmed") ? { google: googleCalendarUrl(event), outlook: outlookCalendarUrl(event) } : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Recruiter actions (signed in)
async function authenticate(req: Request): Promise<{ userId: string; userClient: SupabaseClient } | Response> {
  if (!publicKey) return fail(req, 503, "The interview service is not configured.");
  const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) return fail(req, 401, "Sign in to schedule interviews.");
  const { data, error } = await admin!.auth.getUser(token);
  if (error || !data.user) return fail(req, 401, "Your session expired. Sign in again.");
  const userClient = createClient(projectUrl, publicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userId: data.user.id, userClient };
}

/** The interview, only if the person may review the candidates of its workspace (the database policy decides, not this code). */
async function visibleInterview(userClient: SupabaseClient, body: Record<string, unknown>): Promise<Row | null> {
  const id = typeof body.interviewId === "string" && UUID_RE.test(body.interviewId) ? body.interviewId : "";
  if (!id) return null;
  const { data, error } = await userClient.from("candidate_interviews").select("id,workspace_id,state,room_opened_at").eq("id", id).maybeSingle();
  if (error) throw error;
  return data;
}

/** The responsible people sent with the schedule window: null when the request carries none (leave them as they are), else only people of the workspace (its owner or a member). */
async function parseResponsibles(workspaceId: string, body: Record<string, unknown>): Promise<{ ok: true; ids: string[] | null } | { ok: false }> {
  if (!Array.isArray(body.responsibleIds)) return { ok: true, ids: null };
  const raw = body.responsibleIds as unknown[];
  if (raw.length > 20 || raw.some((id) => typeof id !== "string" || !UUID_RE.test(id))) return { ok: false };
  const ids = [...new Set(raw as string[])];
  if (!ids.length) return { ok: true, ids: [] };
  const [{ data: members }, { data: workspace }] = await Promise.all([
    admin!.from("workspace_members").select("user_id").eq("workspace_id", workspaceId).in("user_id", ids),
    admin!.from("workspaces").select("owner_id").eq("id", workspaceId).maybeSingle(),
  ]);
  const allowed = new Set<string>((members || []).map((m: Row) => m.user_id));
  if (workspace?.owner_id) allowed.add(workspace.owner_id);
  return ids.every((id) => allowed.has(id)) ? { ok: true, ids } : { ok: false };
}

async function actionSchedule(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const seen = await visibleInterview(userClient, body);
  if (!seen) return fail(req, 404, "The interview was not found.");
  if (seen.state !== "awaiting_schedule" && !(OPEN_STATES as readonly string[]).includes(seen.state)) return fail(req, 409, "This interview can no longer be changed.");
  if (seen.room_opened_at) return fail(req, 409, "The meeting room of this interview was already opened, so it can no longer be edited or cancelled.");
  const parsed = parseScheduleInput(body);
  if (!parsed.ok) return fail(req, 400, parsed.error);
  if (!(await planActive(seen.workspace_id))) return fail(req, 402, "An active plan is needed to schedule interviews.");
  const responsibles = await parseResponsibles(seen.workspace_id, body);
  if (!responsibles.ok) return fail(req, 400, "Choose people from this workspace.");
  const v = parsed.value;
  const now = new Date().toISOString();
  const { data: before } = await admin!.from("candidate_interviews").select("sequence,local_start,time_zone,starts_at,responsible_user_ids").eq("id", seen.id).maybeSingle();
  // An interview whose time has passed can only be edited to a NEW time (the database checks a changed time; an unchanged past time would slip through).
  if (before?.starts_at && Date.parse(before.starts_at) <= Date.now() && String(before.local_start).slice(0, 16).replace(" ", "T") === v.localStart && before.time_zone === v.timeZone) return fail(req, 422, "The interview must be in the future.");
  const { data: updated, error } = await admin!.from("candidate_interviews").update({
    state: "invited", kind: v.kind, local_start: v.localStart, time_zone: v.timeZone, duration_minutes: v.durationMinutes,
    meeting_link: v.meetingLink, address: v.address, notes: v.notes, transcription_enabled: v.transcription, minutes_enabled: v.minutes, transcription_refused_at: null, sequence: (before?.sequence ?? 0) + 1, invited_at: now,
    responded_at: null, notice_at: null, notice_reason: null, response_note: null, proposed_times: [], reminder_24h_sent_at: null, reminder_2h_sent_at: null, reminder_10m_sent_at: null, scheduled_by: userId,
    ...(responsibles.ids !== null ? { responsible_user_ids: responsibles.ids } : {}),
  }).eq("id", seen.id).eq("state", seen.state).select("*").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!updated) return fail(req, 409, "This interview can no longer be changed.");
  // the hiring-team link of a Nellio room goes with its candidate link (any other link: none)
  const teamLink = await teamLinkFor(updated);
  if ((updated.team_meeting_link || null) !== teamLink) {
    await admin!.from("candidate_interviews").update({ team_meeting_link: teamLink }).eq("id", updated.id);
    updated.team_meeting_link = teamLink;
  }
  await refreshTokenExpiry(updated);
  const wasFirst = seen.state === "awaiting_schedule";
  await addEvent(updated, wasFirst ? "scheduled" : "updated", "recruiter", userId, { startsAt: updated.starts_at, kind: updated.kind });
  const ctx = await loadContext(updated.id);
  if (!ctx) return fail(req, 404, "The interview was not found.");
  const sent = await sendToCandidate(ctx, wasFirst ? "invite" : "update", String(updated.sequence));
  if (responsibles.ids !== null) await notifyNewResponsibles(ctx, before?.responsible_user_ids || [], responsibles.ids, userId);
  return response(req, 200, sent ? { interview: recruiterRow(updated), emailSent: true } : { interview: recruiterRow(updated), emailSent: false, warning: "The interview was saved, but the e-mail could not be sent. Use Resend to try again." });
}

/** Changes only the responsible people of an interview, at any time: nothing is sent to the candidate; the history says who changed it. */
async function actionSetResponsibles(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const seen = await visibleInterview(userClient, body);
  if (!seen) return fail(req, 404, "The interview was not found.");
  if (seen.state !== "awaiting_schedule" && !(OPEN_STATES as readonly string[]).includes(seen.state)) return fail(req, 409, "This interview can no longer be changed.");
  if (!(await planActive(seen.workspace_id))) return fail(req, 402, "An active plan is needed to schedule interviews.");
  const responsibles = await parseResponsibles(seen.workspace_id, body);
  if (!responsibles.ok || responsibles.ids === null) return fail(req, 400, "Choose people from this workspace.");
  const { data: before } = await admin!.from("candidate_interviews").select("*").eq("id", seen.id).maybeSingle();
  if (!before) return fail(req, 404, "The interview was not found.");
  const had = new Set<string>(before.responsible_user_ids || []);
  if (had.size === responsibles.ids.length && responsibles.ids.every((id) => had.has(id))) return response(req, 200, { interview: recruiterRow(before) });
  const { data: updated, error } = await admin!.from("candidate_interviews").update({ responsible_user_ids: responsibles.ids }).eq("id", seen.id).select("*").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!updated) return fail(req, 404, "The interview was not found.");
  await addEvent(updated, "responsibles_changed", "recruiter", userId, { responsibleIds: responsibles.ids });
  const ctx = await loadContext(updated.id);
  if (ctx) await notifyNewResponsibles(ctx, [...had], responsibles.ids, userId);
  return response(req, 200, { interview: recruiterRow(updated) });
}

/** Registers how an interview went (finalize), or corrects it afterwards. Only the people who may review the candidates, only with an active plan, and only once the interview has started. */
async function actionFinalize(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>, correcting: boolean) {
  const seen = await visibleInterview(userClient, body);
  if (!seen) return fail(req, 404, "The interview was not found.");
  const { data: before } = await admin!.from("candidate_interviews").select("*").eq("id", seen.id).maybeSingle();
  if (!before) return fail(req, 404, "The interview was not found.");
  if (correcting) {
    if (before.state !== "finished" || !before.result_at) return fail(req, 409, "This interview has no result to correct.");
  } else {
    const waiting = (OPEN_STATES as readonly string[]).includes(before.state) || (before.state === "finished" && !before.result_at);
    if (!waiting) return fail(req, 409, "This interview can no longer be changed.");
    if (!before.starts_at || Date.parse(before.starts_at) > Date.now()) return fail(req, 409, "The interview has not started yet.");
  }
  if (!(await planActive(before.workspace_id))) return fail(req, 402, "An active plan is needed to schedule interviews.");
  const parsed = parseResultInput(body);
  if (!parsed.ok) return fail(req, 400, parsed.error);
  const v = parsed.value;
  const patch = { result_reason: v.reason, result_impression: v.impression, result_recommended: v.recommended, result_notes: v.notes };
  let query = admin!.from("candidate_interviews")
    .update(correcting ? patch : { ...patch, state: "finished", result_at: new Date().toISOString(), result_by: userId })
    .eq("id", before.id).eq("state", before.state);
  if (!correcting) query = query.is("result_at", null);
  const { data: updated, error } = await query.select("*").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!updated) return fail(req, 409, "This interview can no longer be changed.");
  await addEvent(updated, correcting ? "result_corrected" : "finalized", "recruiter", userId, { reason: v.reason, impression: v.impression, recommended: v.recommended });
  return response(req, 200, { interview: recruiterRow(updated) });
}

/** The empty "waiting to be scheduled" row of a NEW round, thrown away when the person closes the window without sending (the first interview of a candidate stays waiting: the card is in the column). */
async function actionDiscardRound(req: Request, userClient: SupabaseClient, body: Record<string, unknown>) {
  const seen = await visibleInterview(userClient, body);
  if (!seen) return fail(req, 404, "The interview was not found.");
  if (seen.state !== "awaiting_schedule") return fail(req, 409, "This interview can no longer be changed.");
  const { data: row } = await admin!.from("candidate_interviews").select("flow_id,candidate_email").eq("id", seen.id).maybeSingle();
  if (!row) return fail(req, 404, "The interview was not found.");
  const { count } = await admin!.from("candidate_interviews").select("id", { count: "exact", head: true }).eq("flow_id", row.flow_id).eq("candidate_email", row.candidate_email).neq("id", seen.id).neq("state", "awaiting_schedule");
  if (!count) return fail(req, 409, "This interview can no longer be changed.");
  const { error } = await admin!.from("candidate_interviews").delete().eq("id", seen.id).eq("state", "awaiting_schedule");
  if (error) return databaseFailure(req, error);
  return response(req, 200, { discarded: true });
}

async function actionCancel(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const seen = await visibleInterview(userClient, body);
  if (!seen) return fail(req, 404, "The interview was not found.");
  // an interview still waiting to be scheduled may be cancelled too (it never had a date, nothing was sent to the candidate)
  if (seen.state !== "awaiting_schedule" && !(OPEN_STATES as readonly string[]).includes(seen.state)) return fail(req, 409, "This interview can no longer be changed.");
  if (seen.room_opened_at) return fail(req, 409, "The meeting room of this interview was already opened, so it can no longer be edited or cancelled.");
  const { data: updated, error } = await admin!.from("candidate_interviews").update({ state: "cancelled", notice_at: null, notice_reason: null }).eq("id", seen.id).eq("state", seen.state).select("*").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!updated) return fail(req, 409, "This interview can no longer be changed.");
  await addEvent(updated, "cancelled", "recruiter", userId);
  if (!updated.starts_at) return response(req, 200, { interview: recruiterRow(updated) });
  const ctx = await loadContext(updated.id);
  const sent = ctx ? await sendToCandidate(ctx, "cancel", String(updated.sequence)) : false;
  return response(req, 200, sent ? { interview: recruiterRow(updated), emailSent: true } : { interview: recruiterRow(updated), emailSent: false, warning: "The interview was cancelled, but the e-mail could not be sent." });
}

/** "Re-send link" (owner decision, 2026-11-24): a reminder with the interview details and the meeting link goes to the candidate AND to the responsible
    people. Only while the interview is on (invited or confirmed) and until its end time, also once the meeting room was opened (a late candidate). */
async function actionResend(req: Request, userId: string, userClient: SupabaseClient, body: Record<string, unknown>) {
  const seen = await visibleInterview(userClient, body);
  if (!seen) return fail(req, 404, "The interview was not found.");
  if (seen.state !== "invited" && seen.state !== "confirmed") return fail(req, 409, "This interview can no longer be changed.");
  if (await recentEvents(seen.id, ["resent"], 60) >= 3) return fail(req, 429, "The e-mail was already sent again several times. Try again later.");
  const ctx = await loadContext(seen.id);
  if (!ctx) return fail(req, 404, "The interview was not found.");
  if (Date.parse(ctx.iv.starts_at) + ctx.iv.duration_minutes * 60_000 <= Date.now()) return fail(req, 409, "This interview has already taken place.");
  if (!(await planActive(ctx.iv.workspace_id))) return fail(req, 402, "An active plan is needed to schedule interviews.");
  await addEvent(ctx.iv, "resent", "recruiter", userId);
  const stamp = String(Date.now());
  const sent = await sendToCandidate(ctx, ctx.iv.state === "invited" ? "resendInvited" : "resend", `resend-${stamp}`);
  await notifyRecruiters(ctx, "resent", stamp);
  return response(req, 200, sent ? { interview: recruiterRow(ctx.iv), emailSent: true } : { interview: recruiterRow(ctx.iv), emailSent: false, warning: "The e-mail could not be sent. Try again." });
}

/** A new round for a candidate whose earlier interview is over or was cancelled: makes (or finds) the waiting row, ready to be scheduled. */
async function actionNewRound(req: Request, userClient: SupabaseClient, body: Record<string, unknown>) {
  const flowId = typeof body.flowId === "string" && UUID_RE.test(body.flowId) ? body.flowId : "";
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!flowId || email.length < 3 || email.length > 254) return fail(req, 404, "The candidate was not found.");
  // The person may review this candidate: the database policy on the applicants decides, not this code.
  const { data: applicant, error } = await userClient.from("applicants").select("id,workspace_id").eq("flow_id", flowId).ilike("candidate_email", email.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle();
  if (error) throw error;
  if (!applicant) return fail(req, 404, "The candidate was not found.");
  if (!(await planActive(applicant.workspace_id))) return fail(req, 402, "An active plan is needed to schedule interviews.");
  const { data: open } = await admin!.from("candidate_interviews").select("*").eq("flow_id", flowId).eq("candidate_email", email).in("state", ["awaiting_schedule", ...OPEN_STATES]).maybeSingle();
  if (open) return response(req, 200, { interview: recruiterRow(open) });
  const { data: created, error: insertError } = await admin!.from("candidate_interviews").insert({ workspace_id: applicant.workspace_id, flow_id: flowId, candidate_email: email, applicant_id: applicant.id, state: "awaiting_schedule" }).select("*").maybeSingle();
  if (insertError) return databaseFailure(req, insertError);
  return response(req, 200, { interview: recruiterRow(created) });
}

// ---------------------------------------------------------------------------------------------------------------
// Candidate actions (no sign-in: the secret of the link is the key)
async function contextFromToken(req: Request, body: Record<string, unknown>): Promise<{ ctx: Context } | Response> {
  if (!looksLikeToken(body.token)) return fail(req, 404, "This invitation was not found.");
  const { data: row, error } = await admin!.from("candidate_interview_tokens").select("interview_id,expires_at").eq("token_hash", await hashToken(body.token)).maybeSingle();
  if (error) throw error;
  if (!row) return fail(req, 404, "This invitation was not found.");
  if (Date.parse(row.expires_at) <= Date.now()) return fail(req, 410, "This invitation is no longer available.");
  const ctx = await loadContext(row.interview_id);
  if (!ctx || ctx.iv.state === "awaiting_schedule") return fail(req, 404, "This invitation was not found.");
  return { ctx };
}

async function actionGet(req: Request, body: Record<string, unknown>) {
  const found = await contextFromToken(req, body);
  if (found instanceof Response) return found;
  return response(req, 200, { interview: candidateView(found.ctx) });
}

async function actionRespond(req: Request, body: Record<string, unknown>) {
  const found = await contextFromToken(req, body);
  if (found instanceof Response) return found;
  const { ctx } = found;
  const iv = ctx.iv;
  if (iv.state === "cancelled") return fail(req, 409, "This interview was cancelled.");
  if (iv.state === "reschedule_requested") return fail(req, 409, "Your request is with the hiring team. They will contact you with a new invitation.");
  if (iv.state === "declined") return fail(req, 409, "Your answer is with the hiring team. They will contact you if there is a new time.");
  if (!(OPEN_STATES as readonly string[]).includes(iv.state) || new Date(iv.starts_at).getTime() <= Date.now()) return fail(req, 409, "This interview has already taken place.");
  const parsed = parseAnswer(body);
  if (!parsed.ok) return fail(req, 400, parsed.error);
  const answer = parsed.value;
  if (isRepeat(iv.state, answer)) return response(req, 200, { interview: candidateView(ctx) });
  if (await recentEvents(iv.id, ["confirmed", "declined", "reschedule_requested"], 60) >= 10) return fail(req, 429, "Too many changes. Try again later.");
  const now = new Date().toISOString();
  const { data: updated, error } = await admin!.from("candidate_interviews").update({
    state: stateAfter(answer), responded_at: now, notice_at: now, notice_reason: null,
    response_note: answer.response === "confirm" ? null : answer.note,
    proposed_times: answer.response === "reschedule" ? answer.times.map((local) => ({ local })) : [],
  }).eq("id", iv.id).eq("state", iv.state).select("*").maybeSingle();
  if (error) return databaseFailure(req, error);
  if (!updated) return fail(req, 409, "This interview can no longer be changed.");
  const kind = answer.response === "confirm" ? "confirmed" : answer.response === "decline" ? "declined" : "reschedule_requested";
  await addEvent(updated, kind, "candidate", null, answer.response === "reschedule" ? { times: answer.times } : {});
  const fresh = { ...ctx, iv: updated };
  await notifyRecruiters(fresh, answer.response === "confirm" ? "confirmed" : answer.response === "decline" ? "declined" : "reschedule", String(Date.parse(now)),
    { message: answer.response === "confirm" ? null : answer.note, suggestedTimes: answer.response === "reschedule" ? answer.times : [] });
  return response(req, 200, { interview: candidateView(fresh) });
}

async function actionCalendar(req: Request, body: Record<string, unknown>) {
  const found = await contextFromToken(req, body);
  if (found instanceof Response) return found;
  if (found.ctx.iv.state !== "invited" && found.ctx.iv.state !== "confirmed") return fail(req, 409, "The calendar is not available for this interview.");
  return response(req, 200, { filename: "interview.ics", content: buildIcs(calendarEventOf(found.ctx)) });
}

/** An online interview with no meeting link, 24 hours before: it becomes the notice of the team (bell and notifications page) and they get an e-mail. */
async function alertNoLink(ctx: Context) {
  const now = new Date().toISOString();
  await admin!.from("candidate_interviews").update({ notice_at: now, notice_reason: "link_missing" }).eq("id", ctx.iv.id).eq("state", "confirmed");
  await addEvent(ctx.iv, "link_missing", "system");
  await notifyRecruiters(ctx, "no_link", `nolink-${ctx.iv.sequence}`);
}

/** 10 minutes before a confirmed interview the responsible people are told too (owner decision, 2026-11-25: only this reminder, not the 24 h or
    2 h ones): a notice in the bell and on the notifications page, and an e-mail whose button enters the meeting with the TEAM link. */
async function alertStartingSoon(ctx: Context) {
  await admin!.from("candidate_interviews").update({ notice_at: new Date().toISOString(), notice_reason: "starting_soon" }).eq("id", ctx.iv.id).eq("state", "confirmed");
  const join = ctx.iv.kind === "online" ? detailsOf(ctx.iv, true).meetingLink : null;
  await notifyRecruiters(ctx, "reminder10", `reminder10-${ctx.iv.sequence}`, { joinUrl: join });
}

/** The workspace of this interview is scheduled for deletion: the interview is cancelled by the system (history line "cancelled" with reason
    workspace_deletion) and a candidate who has a date gets the usual cancellation e-mail. A restore does not bring it back. */
async function cancelForDeletion(interviewId: string): Promise<boolean> {
  const { data: before } = await admin!.from("candidate_interviews").select("state").eq("id", interviewId).maybeSingle();
  if (!before) return false;
  const { data: updated, error } = await admin!.from("candidate_interviews").update({ state: "cancelled", notice_at: null, notice_reason: null })
    .eq("id", interviewId).eq("state", before.state).is("room_opened_at", null).select("*").maybeSingle();
  if (error || !updated) return false;
  await addEvent(updated, "cancelled", "system", null, { reason: "workspace_deletion" });
  if (!updated.starts_at || before.state === "declined") return true;
  const ctx = await loadContext(updated.id);
  if (!ctx || !(await sendToCandidate(ctx, "cancel", String(updated.sequence)))) console.error("interviews: cancellation e-mail not sent (workspace deletion)");
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Reminders: woken every 5 minutes by the database, only when one is due. Harmless to call by hand: each reminder is claimed once.
async function actionTick(req: Request) {
  const { data: due, error } = await admin!.rpc("candidate_interview_reminders_due");
  if (error) { console.error("interviews: tick failed", error.message); return fail(req, 500, "Something went wrong. Please try again."); }
  let sent = 0;
  const items = (due || []) as Array<{ interview_id: string; reminder: "24h" | "2h" | "10m" | "cancel" }>;
  // A workspace scheduled for deletion (plano-exclusao-agendada.md): its open interviews are cancelled and the candidate is told.
  for (const item of items.filter((row) => row.reminder === "cancel").slice(0, 50)) {
    if (await cancelForDeletion(item.interview_id)) sent++;
  }
  for (const item of items.filter((row) => row.reminder !== "cancel").slice(0, 50) as Array<{ interview_id: string; reminder: "24h" | "2h" | "10m" }>) {
    const column = `reminder_${item.reminder}_sent_at`;
    const { data: claimed } = await admin!.from("candidate_interviews").update({ [column]: new Date().toISOString() }).eq("id", item.interview_id).eq("state", "confirmed").is(column, null).select("id").maybeSingle();
    if (!claimed) continue;
    const ctx = await loadContext(item.interview_id);
    const ok = ctx ? await sendToCandidate(ctx, item.reminder === "24h" ? "reminder24" : item.reminder === "2h" ? "reminder2" : "reminder10", `${ctx.iv.sequence}`) : false;
    if (ok && ctx) {
      sent++;
      await addEvent(ctx.iv, `reminder_${item.reminder}`, "system");
      if (item.reminder === "24h" && ctx.iv.kind === "online" && !ctx.iv.meeting_link) await alertNoLink(ctx);
      if (item.reminder === "10m") await alertStartingSoon(ctx);
    }
    else await admin!.from("candidate_interviews").update({ [column]: null }).eq("id", item.interview_id); // try again on the next tick
  }
  return response(req, 200, { sent });
}

// ---------------------------------------------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Method not allowed.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This site is not allowed to use the interview service.");
  if (!admin) return fail(req, 503, "The interview service is not configured.");
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail(req, 400, "Send a valid request."); }
  if (!body || typeof body !== "object") return fail(req, 400, "Send a valid request.");
  const action = String(body.action || "");
  try {
    if (action === "get") return await actionGet(req, body);
    if (action === "respond") return await actionRespond(req, body);
    if (action === "calendar") return await actionCalendar(req, body);
    if (action === "tick") return await actionTick(req);
    if (action === "schedule" || action === "cancel" || action === "resend" || action === "newRound" || action === "setResponsibles" || action === "finalize" || action === "correctResult" || action === "discardRound") {
      const auth = await authenticate(req);
      if (auth instanceof Response) return auth;
      if (action === "schedule") return await actionSchedule(req, auth.userId, auth.userClient, body);
      if (action === "cancel") return await actionCancel(req, auth.userId, auth.userClient, body);
      if (action === "newRound") return await actionNewRound(req, auth.userClient, body);
      if (action === "setResponsibles") return await actionSetResponsibles(req, auth.userId, auth.userClient, body);
      if (action === "discardRound") return await actionDiscardRound(req, auth.userClient, body);
      if (action === "finalize" || action === "correctResult") return await actionFinalize(req, auth.userId, auth.userClient, body, action === "correctResult");
      return await actionResend(req, auth.userId, auth.userClient, body);
    }
    return fail(req, 400, "Send a valid request.");
  } catch (error) {
    console.error("interviews: unexpected error", error instanceof Error ? error.message : error);
    return fail(req, 500, "Something went wrong. Please try again.");
  }
});
