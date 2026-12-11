import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";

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

async function revokeAccountInvitations(userId: string, email: string): Promise<string | null> {
  if (!admin) return "Account service is not configured.";
  const normalizedEmail = email.toLowerCase();

  // Pending links created by this account must stop working when its manager leaves.
  const { error: sentError } = await admin.from("workspace_invitations")
    .update({ status: "revoked" }).eq("invited_by", userId).eq("status", "pending");
  if (sentError) return "Pending invitations could not be revoked.";

  // Remove invitation history tied to this account and pending invitations addressed to its email.
  const { error: acceptedError } = await admin.from("workspace_invitations")
    .delete().eq("accepted_user_id", userId);
  if (acceptedError) return "Invitation records could not be removed.";
  const { error: receivedError } = await admin.from("workspace_invitations")
    .delete().eq("invited_email", normalizedEmail).eq("status", "pending");
  if (receivedError) return "Pending invitations addressed to this account could not be removed.";
  return null;
}

// The access token was already checked by Supabase Auth (getUser in the handler below), so its claims can be read here. "amr" lists how this session
// signed in, with the time; a Google or Microsoft sign-in through signInWithIdToken is recorded as "oauth".
function tokenClaims(jwt: string): Record<string, unknown> {
  try {
    const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
  } catch {
    return {};
  }
}

const CONFIRMATION_SECONDS = 5 * 60;
// Microsoft is the provider "azure" in Supabase (plano-login-microsoft.md, 4.5). The browser also sends the provider's ID token of the
// confirmation (owner, 2026-12-10): it is checked here against the provider's public keys, must belong to the identity connected to this
// account and must say the person TYPED their provider password (auth_time) in the last 5 minutes. The confirmation window asks the
// provider to sign in again (Microsoft prompt=login, max_age=0), so somebody at an open computer cannot delete the account with one click.
// The audiences are the PUBLIC client IDs of production and staging (google-auth-config.js, microsoft-auth-config.js), not secrets.
type ProviderRule = { identity: string; notConnected: string; again: string; retype: string; unchecked: string; audiences: string[]; keys: ReturnType<typeof createRemoteJWKSet>; issuerOk: (issuer: string) => boolean };
const CONFIRM_PROVIDERS: Record<string, ProviderRule> = {
  google: {
    identity: "google",
    notConnected: "This account is not connected to Google. Confirm with your password.",
    again: "Confirm with Google again: the confirmation is valid for 5 minutes.",
    retype: "Google did not ask for your password again, so the deletion was not confirmed. Try again and type your Google password.",
    unchecked: "The Google confirmation could not be checked. Try again.",
    audiences: ["1021964914855-2td5aheraqvujukcvm9aedavphv0q14b.apps.googleusercontent.com", "1021964914855-u143r23krr6lrh9si38bj6hrodhm2him.apps.googleusercontent.com"],
    keys: createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")),
    issuerOk: (issuer) => issuer === "https://accounts.google.com" || issuer === "accounts.google.com",
  },
  microsoft: {
    identity: "azure",
    notConnected: "This account is not connected to Microsoft. Confirm with your password.",
    again: "Confirm with Microsoft again: the confirmation is valid for 5 minutes.",
    retype: "Microsoft did not ask for your password again, so the deletion was not confirmed. Try again and type your Microsoft password.",
    unchecked: "The Microsoft confirmation could not be checked. Try again.",
    audiences: ["babf7631-3772-4d6a-a1e4-125b01a678d8", "c5a63d7a-9fd3-491f-8de3-5d91597580dc"],
    keys: createRemoteJWKSet(new URL("https://login.microsoftonline.com/common/discovery/v2.0/keys")),
    issuerOk: (issuer) => /^https:\/\/login\.microsoftonline\.com\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/v2\.0$/.test(issuer),
  },
};

type ConfirmIdentity = { provider?: string; id?: string; identity_data?: Record<string, unknown> };
async function providerConfirmationProblem(provider: string, bearer: string, user: { id: string; identities?: ConfirmIdentity[] }, idToken: string): Promise<string | null> {
  const rule = CONFIRM_PROVIDERS[provider];
  if (!rule) return "Enter your password to confirm account deletion.";
  const connected = (user.identities || []).filter((identity) => identity.provider === rule.identity);
  if (!connected.length) return rule.notConnected;
  // Only an account WITHOUT a password may use this way (the answer comes from the database, for this signed-in person only).
  const asUser = createClient(projectUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${bearer}` } } });
  const { data, error } = await asUser.rpc("my_sign_in_methods");
  if (error) return "Your sign-in methods could not be checked. Try again.";
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || row.has_password !== false) return "This account has a password. Confirm with your password.";
  const amr = Array.isArray(tokenClaims(bearer).amr) ? tokenClaims(bearer).amr as { method?: string; timestamp?: number }[] : [];
  const now = Math.floor(Date.now() / 1000);
  const recent = amr.some((entry) => entry && entry.method === "oauth" && typeof entry.timestamp === "number" && now - entry.timestamp <= CONFIRMATION_SECONDS && entry.timestamp <= now + 60);
  if (!recent) return rule.again;
  // The provider's own token: signed by the provider, for one of our apps, of THIS account's identity, with a password typed just now.
  if (!idToken || idToken.length > 8192) return rule.unchecked;
  let claims: Record<string, unknown>;
  try {
    claims = (await jwtVerify(idToken, rule.keys, { audience: rule.audiences, clockTolerance: 60 })).payload as Record<string, unknown>;
  } catch (error) {
    console.log(JSON.stringify({ deleteConfirm: provider, tokenError: (error as { code?: string })?.code || "invalid" }));
    return rule.unchecked;
  }
  const subjects = new Set(connected.map((identity) => String(identity.identity_data?.sub || identity.id || "")).filter(Boolean));
  if (!rule.issuerOk(String(claims.iss || "")) || !subjects.has(String(claims.sub || ""))) return rule.unchecked;
  const authTime = typeof claims.auth_time === "number" ? claims.auth_time : NaN;
  // Diagnosis only: whether the provider sent auth_time and how old it is, never who.
  console.log(JSON.stringify({ deleteConfirm: provider, hasAuthTime: Number.isFinite(authTime), ageSeconds: Number.isFinite(authTime) ? now - authTime : null }));
  if (!Number.isFinite(authTime) || now - authTime > CONFIRMATION_SECONDS || authTime > now + 60) return rule.retype;
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Use POST for this endpoint.");
  const origin = req.headers.get("origin") || "";
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This application origin is not allowed.");
  if (!admin || !projectUrl || !publicKey) return fail(req, 503, "Account deletion is not configured yet.");

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 16384) return fail(req, 413, "The request is too large.");
  let body: Record<string, unknown>;
  try {
    const rawBody = await req.text();
    if (new TextEncoder().encode(rawBody).byteLength > 16384) return fail(req, 413, "The request is too large.");
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(req, 400, "The request body must be an object.");
    body = parsed as Record<string, unknown>;
  } catch {
    return fail(req, 400, "The request body must be valid JSON.");
  }
  // Two ways to confirm (plano-login-google.md, D7; plano-login-microsoft.md, 4.5): the current password, or, ONLY for an account that has
  // no password (created with Google or Microsoft), a sign-in of a provider connected to it made in the last 5 minutes. An account with a
  // password always needs the password.
  const viaProvider = body.method === "google" || body.method === "microsoft";
  const password = typeof body.password === "string" ? body.password : "";
  if (!viaProvider && (!password || password.length > 1024)) return fail(req, 400, "Enter your password to confirm account deletion.");
  // The security check (Cloudflare Turnstile) token of the browser, forwarded to Supabase Auth: when its CAPTCHA protection is on, the password check below is refused without it.
  const captchaToken = typeof body.captchaToken === "string" ? body.captchaToken.slice(0, 2048) : "";

  const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!bearer) return fail(req, 401, "Sign in again before deleting your account.");
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");
  if (!auth.user.email) return fail(req, 400, "This account has no email address to verify.");

  if (viaProvider) {
    const problem = await providerConfirmationProblem(String(body.method), bearer, auth.user, typeof body.idToken === "string" ? body.idToken : "");
    if (problem) return fail(req, 401, problem);
  }

  // Validate the password through Supabase Auth using only the public key; never log or persist it.
  const verifier = createClient(projectUrl, publicKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  let verifiedUserId = viaProvider ? auth.user.id : "";
  if (!viaProvider) try {
    const { data, error } = await verifier.auth.signInWithPassword({ email: auth.user.email, password, ...(captchaToken ? { options: { captchaToken } } : {}) });
    if (error) {
      const status = Number((error as { status?: number }).status || 0);
      if (status === 429) return fail(req, 429, "Too many password attempts. Wait a moment and try again.");
      if (status >= 500) return fail(req, 503, "Password verification is temporarily unavailable. Try again.");
      return fail(req, 401, "Password verification failed. Check your password and try again.");
    }
    verifiedUserId = data.user?.id || "";
  } catch {
    return fail(req, 503, "Password verification is temporarily unavailable. Try again.");
  } finally {
    try { await verifier.auth.signOut({ scope: "local" }); } catch { /* The temporary verification session is never returned to the browser. */ }
  }
  if (verifiedUserId !== auth.user.id) return fail(req, 401, "Password verification failed. Check your password and try again.");

  // Memberships in other people's workspaces disappear with the account; every workspace the person OWNS is deleted first.
  const { data: ownedWorkspaces, error: ownerError } = await admin
    .from("workspaces").select("id,name").eq("owner_id", auth.user.id).order("created_at").order("id");
  if (ownerError) return fail(req, 503, "Workspace access could not be verified. Your account was not deleted.");

  let workspaceDeleted = false;
  // One at a time; the first failure stops everything, so the account is never deleted while a workspace (or its subscription) is left behind.
  for (const ownedWorkspace of ownedWorkspaces || []) {
    // Reuse the existing owner-only cleanup, which cancels Stripe before deleting workspace data and resumes.
    let billingResponse: Response;
    try {
      billingResponse = await fetch(`${projectUrl.replace(/\/$/, "")}/functions/v1/billing`, {
        method: "POST",
        headers: { apikey: publicKey, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deleteWorkspace", workspaceId: ownedWorkspace.id }),
      });
    } catch {
      return fail(req, 503, "We could not confirm workspace cleanup, so account deletion did not continue. The workspace or subscription may already have been removed or canceled. Refresh and retry to finish safely.");
    }
    let billingResult: Record<string, unknown> = {};
    try {
      const parsed = await billingResponse.json();
      if (parsed && typeof parsed === "object") billingResult = parsed as Record<string, unknown>;
    } catch { /* The stable error below avoids forwarding internal billing details. */ }
    if (billingResult.code === "extra_unpaid") {
      return fail(req, 409, "We could not charge the extra AI usage that is still owed, so your account was not deleted. Update your card, pay it from My Plan and try again.");
    }
    if (!billingResponse.ok || billingResult.deleted !== true) {
      return fail(req, 503, "Workspace cleanup did not finish, so account deletion did not continue. If you had a subscription, it may already have been canceled. Refresh and retry to finish safely, or contact support.");
    }
    workspaceDeleted = true;
  }

  const invitationError = await revokeAccountInvitations(auth.user.id, auth.user.email);
  if (invitationError) {
    const message = workspaceDeleted
      ? "The workspace was deleted, but invitation cleanup did not finish. Refresh and retry account deletion."
      : `Your account was not deleted. ${invitationError}`;
    return fail(req, 503, message);
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(auth.user.id, false);
  if (deleteError) {
    console.error("Supabase Auth account deletion failed", { status: Number((deleteError as { status?: number }).status || 0) });
    const message = workspaceDeleted
      ? "The workspace was deleted, but account deletion could not finish. Refresh and retry Delete account; the workspace will not be recreated."
      : "Your account could not be deleted. No workspace data was removed; try again or contact support.";
    return fail(req, 503, message);
  }

  return response(req, 200, { deleted: true, workspace_deleted: workspaceDeleted });
});
