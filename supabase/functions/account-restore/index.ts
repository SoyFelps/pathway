import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@^22";
import { createClient } from "npm:@supabase/supabase-js@2";
import { newRestoreToken, restoreTokenHash, restoreUrl, sendAccountEmail } from "./account-deletion-email.ts";

// Restoring an account scheduled for deletion (plano-exclusao-agendada.md, stage 3, section 6). JWT OFF: the person cannot sign in (the
// account is blocked), so nothing here needs a session.
//   requestLink { email } — the sign-in screen's "Send restore link": e-mails a NEW link (it replaces the old one) to the account's own
//     address, at most once a minute. The answer is always the same, so it never tells whether an address has an account.
//   restore { token } — the button of the restore screen (one click, so programs that open e-mail links on their own restore nothing):
//     lifts the block, unfreezes the workspaces frozen with the account, turns the subscription renewal back on where it was on, and
//     e-mails a confirmation. Anyone holding the link can restore; the worst case only gives the account back to its owner.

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

const envJsonValue = (name: string): string => {
  try { const parsed = JSON.parse(Deno.env.get(name) || "{}"); return String(parsed.default || ""); }
  catch { return ""; }
};
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
const STRIPE_API_VERSION = "2026-03-25.dahlia; custom_checkout_payment_form_preview=v1";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const APP_URL = Deno.env.get("PATHWAY_APP_URL") || "https://soyfelps.github.io/pathway/";
const LINK_RESEND_SECONDS = 60;
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: STRIPE_API_VERSION as never }) : null;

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
const fail = (req: Request, status: number, message: string) => response(req, status, { error: message });

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Use POST for this endpoint.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This application origin is not allowed.");
  if (!admin) return fail(req, 503, "Account restore is not configured yet.");

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 2048) return fail(req, 413, "The request is too large.");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(req, 400, "The request body must be an object.");
    body = parsed as Record<string, unknown>;
  } catch {
    return fail(req, 400, "The request body must be valid JSON.");
  }
  const env = { resendKey: RESEND_API_KEY, emailFrom: EMAIL_FROM_ADDRESS, appUrl: APP_URL };

  if (body.action === "requestLink") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email)) return fail(req, 400, "Enter a valid email address.");
    const { data: row } = await admin.from("account_deletion_schedules").select("user_id,email,delete_after,restore_sent_at")
      .eq("email", email).gt("delete_after", new Date().toISOString()).maybeSingle();
    if (row && (!row.restore_sent_at || Date.now() - Date.parse(row.restore_sent_at) >= LINK_RESEND_SECONDS * 1000)) {
      const link = await newRestoreToken();
      const sentAt = new Date().toISOString();
      const { error } = await admin.from("account_deletion_schedules").update({ restore_token_hash: link.hash, restore_sent_at: sentAt }).eq("user_id", row.user_id);
      if (!error) await sendAccountEmail(admin, "link", row.user_id, row.email, row.delete_after, restoreUrl(APP_URL, link.token), `account-deletion/${row.user_id}/link/${sentAt}`, env);
    }
    return response(req, 200, { sent: true });
  }

  if (body.action === "restore") {
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!/^[0-9a-f]{64}$/.test(token)) return fail(req, 400, "This restore link is invalid or expired. Ask for a new one on the sign-in screen.");
    const { data: row, error: rowError } = await admin.from("account_deletion_schedules").select("user_id,email,delete_after,requested_at")
      .eq("restore_token_hash", await restoreTokenHash(token)).maybeSingle();
    if (rowError) return fail(req, 503, "The account could not be restored. Try again.");
    if (!row || Date.parse(row.delete_after) <= Date.now()) return fail(req, 404, "This restore link is invalid or expired. Ask for a new one on the sign-in screen.");

    // The block is lifted first: if that fails nothing has changed. If the database part then fails, the block goes back on, so an account is
    // never left signed-in-able with its workspaces still frozen, nor blocked with no schedule (it would never be deleted nor restored).
    const { error: unbanError } = await admin.auth.admin.updateUserById(row.user_id, { ban_duration: "none" });
    if (unbanError) return fail(req, 503, "The account could not be restored. Try again.");
    const { data: unfrozen, error: restoreError } = await admin.rpc("account_deletion_restore", { p_user_id: row.user_id });
    if (restoreError) {
      await admin.auth.admin.updateUserById(row.user_id, { ban_duration: "876000h" });
      return fail(req, 503, "The account could not be restored. Try again.");
    }

    // The subscriptions that were renewing before go back to renewing, while their paid period is still running (as for one workspace).
    // The owner is also told (screen and e-mail) about a paid plan that ended during the 30 days (the workspace is on Free now, so the team
    // cannot work in it until the owner subscribes again) and about a scheduled change to Business that the freeze cancelled. The freeze
    // cancels that change a few seconds before the schedule rows are written, hence the 10-minute margin.
    let renewalFailed = false;
    const items = (Array.isArray(unfrozen) ? unfrozen : []) as Array<{ workspace_id: string; restore_renewal: boolean }>;
    const { data: names } = items.length ? await admin.from("workspaces").select("id,name").in("id", items.map((item) => item.workspace_id)) : { data: [] };
    const nameOf = (id: string) => String((names || []).find((item: { id: string; name: string }) => item.id === id)?.name || "");
    const changesSince = new Date(Date.parse(row.requested_at) - 10 * 60_000).toISOString();
    const planEnded: string[] = [];
    const planChangeCancelled: string[] = [];
    for (const item of items) {
      const { data: subscription } = await admin.from("workspace_subscriptions").select("status,current_period_end,stripe_subscription_id").eq("workspace_id", item.workspace_id).maybeSingle();
      const running = subscription?.status === "active" && Date.parse(subscription.current_period_end || "") > Date.now();
      if (item.restore_renewal && !running) { planEnded.push(nameOf(item.workspace_id)); continue; }
      const { data: cancelledChanges } = await admin.from("workspace_plan_changes").select("id").eq("workspace_id", item.workspace_id)
        .eq("status", "cancelled").gte("finished_at", changesSince).limit(1);
      if (cancelledChanges?.length) planChangeCancelled.push(nameOf(item.workspace_id));
      if (!item.restore_renewal || !subscription?.stripe_subscription_id || !running) continue;
      try {
        if (!stripe) throw new Error("Stripe is not configured.");
        const updated = await stripe.subscriptions.update(subscription.stripe_subscription_id, { cancel_at_period_end: false });
        await admin.from("workspace_subscriptions").update({ cancel_at_period_end: Boolean(updated.cancel_at_period_end) }).eq("workspace_id", item.workspace_id);
      } catch (error) {
        renewalFailed = true;
        console.error("account-restore: a subscription renewal could not be turned back on:", error instanceof Error ? error.message : "unknown error");
      }
    }

    const signIn = new URL("index.html", APP_URL).href;
    const notices = { planEnded, planChangeCancelled };
    await sendAccountEmail(admin, "restored", row.user_id, row.email, row.delete_after, signIn, `account-deletion/${row.user_id}/${row.delete_after}/restored`, env, notices);
    return response(req, 200, { restored: true, email: row.email, renewal: renewalFailed ? "failed" : "ok", planEnded, planChangeCancelled });
  }

  return fail(req, 400, "This action is not supported.");
});
