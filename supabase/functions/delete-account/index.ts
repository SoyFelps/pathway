import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildDeleteCodeEmail } from "./delete-code-email.ts";
import { newRestoreToken, restoreUrl, sendAccountEmail } from "./account-deletion-email.ts";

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
  try {
    const parsed = JSON.parse(Deno.env.get(name) || "{}");
    return String(parsed.default || "");
  } catch {
    return "";
  }
}

const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const publicKey = envJsonValue("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "sb_publishable_YReNH0qn4Y68VHnCjpqg7g_x9lsdu_I";
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

function response(req: Request, status: number, body: unknown) {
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

function fail(req: Request, status: number, message: string) {
  return response(req, status, { error: message });
}

// Every account deletion is confirmed by a code sent to the account's e-mail (owner decision, 2026-12-11): the same way for an account
// with a password, with Google or with Microsoft. One pending code per account (table account_deletion_codes, service role only); only an
// HMAC of the code is stored, it is valid for 10 minutes, 5 wrong tries end it, a new one can be asked for after 60 seconds, and it is
// used once. The code is never logged nor returned to the browser.
const CODE_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_SECONDS = 60;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const APP_URL = Deno.env.get("PATHWAY_APP_URL") || "https://soyfelps.github.io/pathway/";
const DELETION_DAYS = 30;
const BAN_DURATION = "876000h"; // until the account is restored or deleted (see the schedule below)

// The billing function freezes (or, to undo a failed schedule, unfreezes) one workspace, with the person's own session.
async function callBilling(bearer: string, body: Record<string, unknown>): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  const result = await fetch(`${projectUrl.replace(/\/$/, "")}/functions/v1/billing`, {
    method: "POST",
    headers: { apikey: publicKey, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  let parsed: Record<string, unknown> = {};
  try { const value = await result.json(); if (value && typeof value === "object") parsed = value as Record<string, unknown>; } catch { /* stable errors in the caller */ }
  return { ok: result.ok, status: result.status, body: parsed };
}

function newDeletionCode(): string {
  const random = new Uint32Array(1);
  // Rejection sampling keeps every 6-digit code equally likely.
  do { crypto.getRandomValues(random); } while (random[0] >= 4_294_000_000);
  return String(random[0] % 1_000_000).padStart(6, "0");
}

async function deletionCodeHash(userId: string, code: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(serviceKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`account-deletion:${userId}:${code}`));
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

async function sendDeletionCode(userId: string, to: string, code: string): Promise<boolean> {
  try {
    if (!RESEND_API_KEY || !admin) { console.log("delete-account: code e-mail skipped, RESEND_API_KEY is not configured."); return false; }
    const { data: profile } = await admin.from("profiles").select("ui_language").eq("user_id", userId).maybeSingle();
    const mail = buildDeleteCodeEmail({ language: profile?.ui_language, code, minutes: CODE_MINUTES });
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `Nellio <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) { console.error(`delete-account: code e-mail rejected (HTTP ${result.status}).`); return false; }
    return true;
  } catch (error) {
    console.error("delete-account: code e-mail failed:", error instanceof Error ? error.name : "unknown error");
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Use POST for this endpoint.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This application origin is not allowed.");
  if (!admin || !projectUrl || !publicKey) return fail(req, 503, "Account deletion is not configured yet.");

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 4096) return fail(req, 413, "The request is too large.");
  let body: Record<string, unknown>;
  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 4096) return fail(req, 413, "The request is too large.");
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(req, 400, "The request body must be an object.");
    body = parsed as Record<string, unknown>;
  } catch {
    return fail(req, 400, "The request body must be valid JSON.");
  }
  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!bearer) return fail(req, 401, "Sign in again before deleting your account.");
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");
  if (!auth.user.email) return fail(req, 400, "This account has no email address to verify.");
  const userId = auth.user.id;

  // Step 1: e-mail a new code to the account's own address.
  if (body.action === "sendCode") {
    const { data: previous, error: previousError } = await admin.from("account_deletion_codes").select("sent_at").eq("user_id", userId).maybeSingle();
    if (previousError) return fail(req, 503, "The code could not be prepared. Try again.");
    if (previous && Date.now() - Date.parse(previous.sent_at) < CODE_RESEND_SECONDS * 1000) return fail(req, 429, "Wait a minute before asking for a new code.");
    const code = newDeletionCode();
    const now = new Date();
    const { error: saveError } = await admin.from("account_deletion_codes").upsert({
      user_id: userId, code_hash: await deletionCodeHash(userId, code), attempts: 0,
      sent_at: now.toISOString(), expires_at: new Date(now.getTime() + CODE_MINUTES * 60_000).toISOString(),
    });
    if (saveError) return fail(req, 503, "The code could not be prepared. Try again.");
    if (!(await sendDeletionCode(userId, auth.user.email, code))) {
      await admin.from("account_deletion_codes").delete().eq("user_id", userId);
      return fail(req, 503, "The code e-mail could not be sent. Try again in a few minutes.");
    }
    return response(req, 200, { sent: true, minutes: CODE_MINUTES });
  }

  // Step 2: the code from the e-mail confirms the deletion.
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) return fail(req, 400, "Enter the 6-digit code from the e-mail.");
  const { data: pending, error: pendingError } = await admin.from("account_deletion_codes").select("code_hash,expires_at,attempts").eq("user_id", userId).maybeSingle();
  if (pendingError) return fail(req, 503, "The code could not be checked. Try again.");
  if (!pending || Date.parse(pending.expires_at) <= Date.now()) return fail(req, 401, "This code expired. Ask for a new code.");
  if (pending.attempts >= CODE_MAX_ATTEMPTS) return fail(req, 401, "Too many wrong codes. Ask for a new code.");
  if (!sameHex(await deletionCodeHash(userId, code), pending.code_hash)) {
    const attempts = pending.attempts + 1;
    await admin.from("account_deletion_codes").update({ attempts }).eq("user_id", userId).eq("code_hash", pending.code_hash);
    return fail(req, 401, attempts >= CODE_MAX_ATTEMPTS ? "Too many wrong codes. Ask for a new code." : "This code is not right. Check the e-mail and try again.");
  }
  // Used once: only the request that removes the row goes on.
  const { data: used, error: useError } = await admin.from("account_deletion_codes").delete().eq("user_id", userId).eq("code_hash", pending.code_hash).select("user_id").maybeSingle();
  if (useError || !used) return fail(req, 401, "This code expired. Ask for a new code.");

  // Scheduled deletion (plano-exclusao-agendada.md, stage 3): the account is deleted 30 days from now by the daily job (billing-reconcile),
  // and can be restored until then with the link of the e-mail (account-restore). Order matters, and a failure undoes what was done:
  //   1. the account row (its date is the date of every workspace frozen with it);
  //   2. each workspace the person OWNS that is not already scheduled is frozen by billing (extra AI usage is charged first, the subscription
  //      stops renewing, the members are told), with the reason 'account';
  //   3. the account is blocked (Supabase Auth ban) and signed out everywhere. The ban has no 30-day limit on purpose: the final deletion
  //      runs once a day, so a ban of exactly 30 days could end a few hours before it. A restore lifts it; the deletion removes the account.
  //   4. the e-mail with the restore link (a failed e-mail does not undo anything: the sign-in screen can send a new link).
  const { data: already } = await admin.from("account_deletion_schedules").select("delete_after").eq("user_id", userId).maybeSingle();
  if (already) return response(req, 200, { scheduled: true, deletion_at: already.delete_after });
  const deleteAfter = new Date(Date.now() + DELETION_DAYS * 86_400_000).toISOString();
  const { error: rowError } = await admin.from("account_deletion_schedules").insert({ user_id: userId, email: auth.user.email.toLowerCase(), delete_after: deleteAfter });
  if (rowError) return fail(req, 503, "The account deletion could not be scheduled. Nothing was changed; try again.");

  const { data: ownedWorkspaces, error: ownerError } = await admin.from("workspaces").select("id").eq("owner_id", userId).order("created_at").order("id");
  const { data: scheduledAlready, error: scheduledError } = await admin.from("workspace_deletion_schedules").select("workspace_id").eq("owner_id", userId);
  if (ownerError || scheduledError) {
    await admin.from("account_deletion_schedules").delete().eq("user_id", userId);
    return fail(req, 503, "Workspace access could not be verified. Nothing was changed; try again.");
  }
  const skip = new Set((scheduledAlready || []).map((row: { workspace_id: string }) => row.workspace_id));
  const frozen: string[] = [];
  const undo = async () => {
    for (const workspaceId of frozen) {
      try { await callBilling(bearer, { action: "restoreWorkspace", workspaceId, reason: "account" }); }
      catch { console.error("delete-account: a workspace could not be unfrozen after a failed schedule."); }
    }
    await admin.from("account_deletion_schedules").delete().eq("user_id", userId);
  };
  for (const owned of ownedWorkspaces || []) {
    if (skip.has(owned.id)) continue;
    let outcome: { ok: boolean; status: number; body: Record<string, unknown> };
    try { outcome = await callBilling(bearer, { action: "scheduleWorkspaceDeletion", workspaceId: owned.id, confirmed: true, reason: "account" }); }
    catch { outcome = { ok: false, status: 503, body: {} }; }
    if (!outcome.ok || outcome.body.scheduled !== true) {
      await undo();
      if (outcome.body.code === "extra_unpaid") return fail(req, 409, "We could not charge the extra AI usage that is still owed, so your account was not deleted. Update your card, pay it from My Plan and try again.");
      return fail(req, 503, "A workspace could not be prepared for deletion, so your account was not deleted. Try again in a few minutes.");
    }
    frozen.push(owned.id);
  }

  const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: BAN_DURATION });
  if (banError) {
    await undo();
    return fail(req, 503, "The account deletion could not be scheduled. Nothing was changed; try again.");
  }
  // Sign out every device. Supabase Auth refuses a logout for a banned user (403 user_banned) and the ban must come first (the undo
  // above still needs this session), so the sessions are removed in the database. If this fails, the ban still refuses every
  // refresh, so the other devices lose access within an hour.
  const { error: sessionsError } = await admin.rpc("account_sessions_revoke", { p_user_id: userId });
  if (sessionsError) console.error("delete-account: the sessions could not be removed after the ban.");

  const link = await newRestoreToken();
  await admin.from("account_deletion_schedules").update({ restore_token_hash: link.hash, restore_sent_at: new Date().toISOString() }).eq("user_id", userId);
  const env = { resendKey: RESEND_API_KEY, emailFrom: EMAIL_FROM_ADDRESS, appUrl: APP_URL };
  const emailed = await sendAccountEmail(admin, "scheduled", userId, auth.user.email, deleteAfter, restoreUrl(APP_URL, link.token), `account-deletion/${userId}/${deleteAfter}/scheduled`, env);
  return response(req, 200, { scheduled: true, deletion_at: deleteAfter, emailed });
});
