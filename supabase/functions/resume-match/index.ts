import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";
import { strFromU8, unzipSync } from "npm:fflate@0.8.2";
import { callGemini, type UsageReport } from "./gemini.ts";
import {
  buildMatchRequest, buildPointsRequest, cleanDescription, computeOutcome, criteriaFor, descriptionIsUsable, docxXmlToText, effectiveLines, fileKind, looksLikePdf,
  MAX_ATTEMPTS, parseMatch, parsePoints, pointsSource, retryDelaySeconds, type ResumeInput,
} from "./logic.ts";
import { buildNameRequest, NAME_MODELS, namesDiffer, parseName } from "./name-check.ts";

// Resume match (plano-avaliacao-curriculo.md). Two ways in, JWT verification OFF on purpose (this function authenticates the person itself):
//  1. {"action":"tick"}: the database job `resume-match-tick` wakes it every 10 seconds while a row of resume_matches is pending. It evaluates up to
//     TICK_BATCH due rows. Harmless if anyone calls it: it only works through the queue the database filled.
//  2. {"action":"redo","applicantId"}: a signed-in person with access to Applicants asks for a new evaluation of one application (it waits for the answer).
//     A redo replaces the stored result only when it ends with a result (or an unreadable file); other refusals (no credits, no criteria…) leave it as it was.
// Every Gemini answer goes to the AI credits ledger (tokens only). The Gemini key is the project secret GEMINI_API_CHECK_RESUME (one per project).
// Next to the match, a separate check reads the name written on the resume (name-check.ts, plano-conferencia-curriculo.md): a clearly different name is kept for
// an alert in the panel. It never changes the match, and when it fails the match is saved as always.
// Never logged: the resume, the job text, the model's answer, the key.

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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BUCKET = "applicant-resumes";
const TICK_BATCH = 3;
const LEASE_SECONDS = 180;

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const geminiKey = Deno.env.get("GEMINI_API_CHECK_RESUME") || "";
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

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
const fail = (req: Request, status: number, code: string, message: string) => response(req, status, { error: message, code });

// ---------------------------------------------------------------------------------------------------------------- one evaluation

type Skip = "no_criteria" | "ai_disabled" | "no_credits" | "no_plan" | "unsupported_file" | "unreadable_file";
type Evaluation =
  | { kind: "done"; score: number; level: string; result: unknown; language: string; nameMismatch?: string | null }
  | { kind: "skipped"; reason: Skip };

interface MatchRow { id: string; workspace_id: string; flow_id: string; applicant_id: string; attempts: number }

async function premiumActive(workspaceId: string): Promise<boolean> {
  const { data, error } = await admin!.from("workspace_subscriptions").select("status,current_period_end").eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw error;
  return data?.status === "active" && Date.parse(data.current_period_end || "") > Date.now();
}

async function snapshotDescription(publishedFlowId: string | null): Promise<string> {
  if (!publishedFlowId) return "";
  const { data, error } = await admin!.from("published_flows").select("snapshot").eq("id", publishedFlowId).maybeSingle();
  if (error) throw error;
  return cleanDescription((data?.snapshot as { jobDescription?: unknown } | null)?.jobDescription);
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function recordUsage(workspaceId: string, feature: string, sourceId: string, runId: string, reports: UsageReport[], label = "") {
  for (const [index, report] of reports.entries()) {
    try {
      const { error } = await admin!.rpc("ai_record_usage", {
        p_workspace_id: workspaceId, p_feature: feature, p_source_id: sourceId, p_part: `${runId}:${label}${index + 1}`, p_model: report.model,
        p_input_text: report.inputText, p_input_audio: report.inputAudio, p_output: report.output,
      });
      if (error) console.error("resume-match: usage not recorded", error.message);
    } catch (error) {
      console.error("resume-match: usage not recorded", error instanceof Error ? error.message : "unknown error");
    }
  }
}

/** The points of the job description, taken once per published description and kept for every candidate of the job. */
async function descriptionPoints(row: MatchRow, jobTitle: string, description: string, runId: string): Promise<string[]> {
  const hash = await sha256(pointsSource(jobTitle, description));
  const { data: stored, error } = await admin!.from("resume_match_criteria").select("source_hash,points").eq("flow_id", row.flow_id).maybeSingle();
  if (error) throw error;
  if (stored && stored.source_hash === hash && Array.isArray(stored.points)) return stored.points.map(String);
  const reports: UsageReport[] = [];
  let points: string[];
  try {
    points = parsePoints(await callGemini(buildPointsRequest(jobTitle, description), { apiKey: geminiKey, onUsage: (report) => reports.push(report) }));
  } finally {
    await recordUsage(row.workspace_id, "resume_match_criteria", row.flow_id, runId, reports);
  }
  const { error: saveError } = await admin!.from("resume_match_criteria")
    .upsert({ flow_id: row.flow_id, workspace_id: row.workspace_id, source_hash: hash, points }, { onConflict: "flow_id" });
  if (saveError) throw saveError;
  return points;
}

async function readResume(path: string, kind: "pdf" | "docx"): Promise<ResumeInput | null> {
  const { data, error } = await admin!.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error("resume_download_failed");
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (kind === "pdf") return looksLikePdf(bytes) ? { kind: "pdf", base64: encodeBase64(bytes) } : null;
  try {
    const files = unzipSync(bytes, { filter: (file) => file.name === "word/document.xml" });
    const xml = files["word/document.xml"];
    const text = xml ? docxXmlToText(strFromU8(xml)) : "";
    return text.length >= 40 ? { kind: "text", text } : null;
  } catch {
    return null; // not a real DOCX
  }
}

/** The name on the resume when it clearly is not the candidate's, null when it matches (or is not there), undefined when the check failed. Never throws. */
async function checkName(row: MatchRow, candidateName: string, resume: ResumeInput, runId: string): Promise<string | null | undefined> {
  const reports: UsageReport[] = [];
  try {
    const answer = await callGemini(buildNameRequest(resume), { apiKey: geminiKey, models: NAME_MODELS, onUsage: (report) => reports.push(report) });
    const found = parseName(answer, resume.kind === "text" ? resume.text : undefined);
    return found && namesDiffer(candidateName, found) ? found : null;
  } catch {
    console.error("resume-match: name check failed");
    return undefined;
  } finally {
    await recordUsage(row.workspace_id, "resume_match", row.applicant_id, runId, reports, "name"); // same run = same line of the usage history
  }
}

/** Everything one evaluation needs, in the order that spends nothing until it has to. Throws only on a real problem (to be tried again). */
async function evaluate(row: MatchRow, runId: string): Promise<Evaluation> {
  const [{ data: applicant, error: applicantError }, { data: flow, error: flowError }] = await Promise.all([
    admin!.from("applicants").select("id,candidate_name,published_flow_id,resume_path,resume_content_type").eq("id", row.applicant_id).maybeSingle(),
    admin!.from("application_flows").select("id,job_title,resume_requirements,interview_language,active_published_flow_id").eq("id", row.flow_id).maybeSingle(),
  ]);
  if (applicantError) throw applicantError;
  if (flowError) throw flowError;
  if (!applicant || !flow) throw new Error("gone");

  // The description the candidates see: the job's live published version, else the one this candidate applied to.
  const description = (await snapshotDescription(flow.active_published_flow_id)) || (await snapshotDescription(applicant.published_flow_id));
  let lines = effectiveLines(flow.resume_requirements, descriptionIsUsable(description));
  if (!lines.length) return { kind: "skipped", reason: "no_criteria" };

  if (!(await premiumActive(row.workspace_id))) return { kind: "skipped", reason: "no_plan" };
  const { data: status, error: statusError } = await admin!.rpc("ai_credit_status", { p_workspace_id: row.workspace_id });
  if (statusError) throw statusError;
  if (status?.canUse?.resumeMatch !== true) return { kind: "skipped", reason: status?.blockedBy?.resumeMatch === "ai_disabled" ? "ai_disabled" : "no_credits" };

  const kind = fileKind(applicant.resume_content_type, applicant.resume_path);
  if (kind === "unsupported") return { kind: "skipped", reason: "unsupported_file" };
  const resume = await readResume(String(applicant.resume_path || ""), kind);
  if (!resume) return { kind: "skipped", reason: "unreadable_file" };

  let points: string[] = [];
  if (lines.some((line) => line.kind === "description")) {
    points = await descriptionPoints(row, String(flow.job_title || ""), description, runId);
    if (!points.length) { // the description says nothing a resume could show: measure with the requirements alone
      lines = effectiveLines(flow.resume_requirements, false);
      if (!lines.length) return { kind: "skipped", reason: "no_criteria" };
    }
  }
  const language = ["en", "pt", "es"].includes(String(flow.interview_language)) ? String(flow.interview_language) : "en";
  const criteria = criteriaFor(lines, points);
  const nameCheck = checkName(row, String(applicant.candidate_name || ""), resume, runId); // at the same time as the match
  const reports: UsageReport[] = [];
  let data: unknown;
  try {
    data = await callGemini(buildMatchRequest(String(flow.job_title || ""), criteria, resume, language), { apiKey: geminiKey, onUsage: (report) => reports.push(report) });
  } catch (error) {
    // Google refuses a broken or protected PDF with 400 (a bad request of ours would fail the text request above too).
    if (resume.kind === "pdf" && error instanceof Error && error.message === "gemini_http_400") return { kind: "skipped", reason: "unreadable_file" };
    throw error;
  } finally {
    await recordUsage(row.workspace_id, "resume_match", row.applicant_id, runId, reports);
    await nameCheck; // its tokens are recorded even when the match fails
  }
  const parsed = parseMatch(data, criteria, resume.kind === "text" ? resume.text : undefined);
  if (!parsed.readable) return { kind: "skipped", reason: "unreadable_file" };
  const outcome = computeOutcome(lines, points, parsed);
  return { kind: "done", score: outcome.score, level: outcome.level, result: outcome.result, language, nameMismatch: await nameCheck };
}

function storedFields(evaluation: Evaluation, runId: string) {
  const base = { run_id: runId, lease_until: null, last_error: null, evaluated_at: new Date().toISOString() };
  return evaluation.kind === "done"
    ? { ...base, state: "done", skip_reason: null, level: evaluation.level, score: evaluation.score, result: evaluation.result, language: evaluation.language, resume_name_mismatch: evaluation.nameMismatch ?? null }
    : { ...base, state: "skipped", skip_reason: evaluation.reason, level: null, score: null, result: null, resume_name_mismatch: null };
}

// ---------------------------------------------------------------------------------------------------------------- the queue

/** Workspaces scheduled for deletion (plano-exclusao-agendada.md): nothing new goes out from them; what waits is sent after a restore. */
async function frozenWorkspaces(): Promise<Set<string>> {
  const { data, error } = await admin!.from("workspace_deletion_schedules").select("workspace_id");
  if (error) throw error;
  return new Set((data || []).map((row: { workspace_id: string }) => row.workspace_id));
}

async function leaseDueRows(): Promise<MatchRow[]> {
  const now = new Date().toISOString();
  const { data: due, error } = await admin!.from("resume_matches").select("id,workspace_id")
    .eq("state", "pending").lte("next_at", now).or(`lease_until.is.null,lease_until.lt.${now}`).order("next_at").limit(TICK_BATCH);
  if (error) throw error;
  const frozen = await frozenWorkspaces();
  const open = (due || []).filter((row: { workspace_id: string }) => !frozen.has(row.workspace_id));
  if (!open.length) return [];
  const { data: rows, error: leaseError } = await admin!.from("resume_matches")
    .update({ lease_until: inSeconds(LEASE_SECONDS) })
    .in("id", open.map((row: { id: string }) => row.id)).eq("state", "pending").or(`lease_until.is.null,lease_until.lt.${now}`)
    .select("id,workspace_id,flow_id,applicant_id,attempts");
  if (leaseError) throw leaseError;
  return rows ?? [];
}

async function tick(req: Request): Promise<Response> {
  const counts = { done: 0, skipped: 0, retry: 0, failed: 0 };
  for (const row of await leaseDueRows()) {
    const runId = crypto.randomUUID();
    try {
      const evaluation = await evaluate(row, runId);
      const { error } = await admin!.from("resume_matches").update({ ...storedFields(evaluation, runId), attempts: row.attempts + 1 }).eq("id", row.id).eq("state", "pending");
      if (error) throw error;
      counts[evaluation.kind]++;
    } catch (error) {
      const attempts = row.attempts + 1;
      const code = error instanceof Error ? error.message.slice(0, 120) : "unknown error";
      console.error("resume-match: evaluation failed", code);
      if (code === "gone") { counts.failed++; continue; } // the application or the job was deleted meanwhile: the cascade removes the row
      const update = attempts >= MAX_ATTEMPTS
        ? { state: "skipped", skip_reason: "failed", attempts, lease_until: null, last_error: code, evaluated_at: new Date().toISOString() }
        : { attempts, lease_until: null, last_error: code, next_at: inSeconds(retryDelaySeconds(attempts)) };
      await admin!.from("resume_matches").update(update).eq("id", row.id).eq("state", "pending");
      counts[attempts >= MAX_ATTEMPTS ? "failed" : "retry"]++;
    }
  }
  return response(req, 200, counts);
}

// ---------------------------------------------------------------------------------------------------------------- redo (signed in)

/** The owner, or a member with access to Applicants. (Members also need the plan to be active, which every evaluation checks for everyone.) */
async function mayReview(userId: string, workspaceId: string): Promise<boolean> {
  const { data: workspace, error } = await admin!.from("workspaces").select("owner_id").eq("id", workspaceId).maybeSingle();
  if (error) throw error;
  if (!workspace) return false;
  const { data: frozen, error: frozenError } = await admin!.rpc("workspace_is_frozen", { p_workspace_id: workspaceId });
  if (frozenError) throw frozenError;
  if (frozen === true) return false; // scheduled for deletion: nobody works in it
  if (workspace.owner_id === userId) return true;
  const { data: member, error: memberError } = await admin!.from("workspace_members").select("can_applicants").eq("workspace_id", workspaceId).eq("user_id", userId).maybeSingle();
  if (memberError) throw memberError;
  return member?.can_applicants === true;
}

const REDO_REFUSALS: Partial<Record<Skip, [number, string]>> = {
  no_criteria: [409, "This job has no description or requirements to compare the resume with."],
  no_plan: [403, "Resume match needs a paid plan."],
  ai_disabled: [403, "AI features are turned off for this workspace."],
  no_credits: [402, "You have used all your AI credits for this period."],
};

const publicMatch = (row: Record<string, unknown> | null) => row && ({
  id: row.id, applicantId: row.applicant_id, state: row.state, skipReason: row.skip_reason || null, level: row.level || null, result: row.result || null,
  language: row.language || null, nameMismatch: row.resume_name_mismatch || null, requestedBy: row.requested_by || null, evaluatedAt: row.evaluated_at || null,
});

async function redo(req: Request, userId: string, applicantId: string): Promise<Response> {
  const { data: applicant, error } = await admin!.from("applicants").select("id,workspace_id,flow_id").eq("id", applicantId).maybeSingle();
  if (error) throw error;
  if (!applicant || !(await mayReview(userId, applicant.workspace_id))) return fail(req, 404, "not_found", "This application could not be found.");

  // One row per application: create it for an application that has none (one that arrived in Failed, or older than this feature).
  await admin!.from("resume_matches").upsert(
    { workspace_id: applicant.workspace_id, flow_id: applicant.flow_id, applicant_id: applicant.id, state: "skipped", skip_reason: "no_criteria" },
    { onConflict: "applicant_id", ignoreDuplicates: true },
  );
  const now = new Date().toISOString();
  const { data: leased, error: leaseError } = await admin!.from("resume_matches")
    .update({ lease_until: inSeconds(LEASE_SECONDS) })
    .eq("applicant_id", applicant.id).or(`lease_until.is.null,lease_until.lt.${now}`)
    .select("id,workspace_id,flow_id,applicant_id,attempts,state").maybeSingle();
  if (leaseError) throw leaseError;
  if (!leased) return fail(req, 409, "busy", "This resume is being evaluated right now. Try again in a moment.");

  const runId = crypto.randomUUID();
  let evaluation: Evaluation;
  try {
    evaluation = await evaluate(leased, runId);
  } catch (error) {
    await admin!.from("resume_matches").update({ lease_until: null }).eq("id", leased.id);
    throw error;
  }
  if (evaluation.kind === "skipped" && REDO_REFUSALS[evaluation.reason]) {
    // A stored result stays as it was; a row that never had one now says why it has none.
    await admin!.from("resume_matches").update(leased.state === "done" ? { lease_until: null } : { ...storedFields(evaluation, runId), attempts: 0 }).eq("id", leased.id);
    const [status, message] = REDO_REFUSALS[evaluation.reason]!;
    return fail(req, status, evaluation.reason, message);
  }
  const { data: saved, error: saveError } = await admin!.from("resume_matches")
    .update({ ...storedFields(evaluation, runId), attempts: 0, next_at: now, requested_by: userId }).eq("id", leased.id)
    .select("id,applicant_id,state,skip_reason,level,result,language,resume_name_mismatch,requested_by,evaluated_at").single();
  if (saveError) throw saveError;
  return response(req, 200, { match: publicMatch(saved) });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, null);
  if (req.method !== "POST") return fail(req, 405, "method", "Use POST.");
  if (!admin || !geminiKey) return fail(req, 503, "not_configured", "The resume match service is not configured.");
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 4_000) return fail(req, 413, "too_large", "The request is too large.");
    body = JSON.parse(text);
  } catch { return fail(req, 400, "bad_request", "The request could not be read."); }
  try {
    if (body?.action === "tick") return await tick(req);
    if (body?.action !== "redo") return fail(req, 400, "bad_request", "The request could not be read.");
    const token = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
    if (!token) return fail(req, 401, "signed_out", "Sign in to use AI.");
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return fail(req, 401, "signed_out", "Your session expired. Sign in again.");
    const applicantId = typeof body.applicantId === "string" && UUID_RE.test(body.applicantId) ? body.applicantId : "";
    if (!applicantId) return fail(req, 400, "bad_request", "The request could not be read.");
    return await redo(req, authData.user.id, applicantId);
  } catch (error) {
    console.error("resume-match failed:", error instanceof Error ? error.message.slice(0, 120) : "unknown error");
    return fail(req, 502, "ai_unavailable", "The AI could not answer right now. Try again in a moment.");
  }
});
