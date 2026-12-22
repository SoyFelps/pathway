import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildTeamInviteEmail } from "./invite-email.ts";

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
const TOKEN_RE = /^[a-f0-9]{64}$/i;
// Team seats by plan (plano-planos.md): the database enforces them (plan_seat_limit); the screen shows them.
const SEAT_LIMITS: Record<string, number> = { business: 3, agency: 6 };
const seatLimitFor = (plan?: string) => SEAT_LIMITS[plan || ""] ?? 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); }
  catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const publicKey = envJsonValue("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "sb_publishable_YReNH0qn4Y68VHnCjpqg7g_x9lsdu_I";
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

// Team invitations go by e-mail (owner decision, 2026-12-10). The link is the only copy of the secret: it goes to the invitee's inbox and
// is never returned to the browser of the person who invites nor logged. A failed e-mail never undoes the invitation: the screen offers
// "Re-send e-mail". Resend keeps an Idempotency-Key for 24 hours, so the same invitation is e-mailed at most once per 10-minute window
// (a burst of clicks on "Re-send" sends one e-mail).
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
const RESEND_WINDOW_MS = 10 * 60 * 1000;

async function sendTeamInviteEmail(invitationId: string, to: string, inviteUrl: string, expiresAt: string, workspaceName: string, inviter: { id: string; email?: string }): Promise<boolean> {
  try {
    if (!RESEND_API_KEY || !admin) { console.log("team: invitation e-mail skipped, RESEND_API_KEY is not configured."); return false; }
    const { data: profile } = await admin.from("profiles").select("first_name,last_name,ui_language").eq("user_id", inviter.id).maybeSingle();
    const mail = buildTeamInviteEmail({
      language: profile?.ui_language, workspaceName, inviterName: `${profile?.first_name || ""} ${profile?.last_name || ""}`,
      inviterEmail: inviter.email || "", inviteUrl, expiresAt,
    });
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `Nellio <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `team-invite/${invitationId}/${Math.floor(Date.now() / RESEND_WINDOW_MS)}` },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) { console.error(`team: invitation e-mail rejected (HTTP ${result.status}).`); return false; }
    return true;
  } catch (error) {
    console.error("team: invitation e-mail failed:", error instanceof Error ? error.name : "unknown error");
    return false;
  }
}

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
function fail(req: Request, status: number, message: string): Response { return response(req, status, { error: message }); }
function cleanText(value: unknown, max = 254): string { return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max); }
function normalizePermissions(value: unknown) {
  const permissions = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    can_flows: permissions.flows !== false,
    can_applicants: permissions.applicants !== false,
    can_manage_team: permissions.team !== false,
    can_customize_stages: permissions.stages !== false,
    can_view_reports: permissions.reports !== false,
    // Diversity is OFF unless explicitly ticked; null (not sent by an older client) leaves a member's current value untouched.
    can_diversity: typeof permissions.diversity === "boolean" ? permissions.diversity : null,
    // Companies (2026-12-04): null (not sent by an older client) means "ON for a new invitation, untouched for an existing member".
    can_manage_companies: typeof permissions.companies === "boolean" ? permissions.companies : null,
    // Workflows (2026-12-21): OFF unless explicitly ticked, like Diversity; null leaves a member's current value untouched.
    can_workflows: typeof permissions.workflows === "boolean" ? permissions.workflows : null,
  };
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
async function invitationEncryptionKey(): Promise<CryptoKey> {
  if (!serviceKey) throw new Error("Team service encryption is not configured.");
  const keyBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serviceKey));
  return crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptInviteToken(token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await invitationEncryptionKey(), new TextEncoder().encode(token));
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ciphertext))}`;
}
async function decryptInviteToken(encrypted: string): Promise<string> {
  const match = /^v1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{107})$/.exec(encrypted);
  if (!match) throw new Error("This invitation link cannot be recovered.");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64UrlDecode(match[1]) }, await invitationEncryptionKey(), base64UrlDecode(match[2]));
  const token = new TextDecoder().decode(plaintext);
  if (!TOKEN_RE.test(token)) throw new Error("This invitation link cannot be recovered.");
  return token;
}
function createInviteToken(): string {
  const random = crypto.getRandomValues(new Uint8Array(32));
  return [...random].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function authenticate(req: Request): Promise<{ user: { id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> }; token: string; userClient: SupabaseClient } | Response> {
  if (!admin || !publicKey) return fail(req, 500, "Team service is not configured.");
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!token) return fail(req, 401, "Sign in to use team features.");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return fail(req, 401, "Your session expired. Sign in again.");
  const userClient = createClient(projectUrl, publicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { user: { id: data.user.id, email: data.user.email, email_confirmed_at: data.user.email_confirmed_at, user_metadata: data.user.user_metadata || {} }, token, userClient };
}

// A person can own several workspaces and belong to others. With a workspace id the person must be its owner or a member of it.
// Without one (an older app version, or a first load) the last workspace used is taken, then the oldest owned one, then the oldest membership.
async function getWorkspaceContext(userId: string, requestedId = "") {
  if (!admin) throw new Error("Team service is not configured.");
  const [{ data: owned, error: ownedError }, { data: memberships, error: membershipsError }, { data: profile, error: profileError }] = await Promise.all([
    admin.from("workspaces").select("id,name,created_at,owner_id").eq("owner_id", userId).order("created_at").order("id"),
    admin.from("workspace_members")
      .select("id,workspace_id,user_id,member_email,can_flows,can_applicants,can_manage_team,can_customize_stages,can_view_reports,can_diversity,can_manage_companies,can_workflows,created_at")
      .eq("user_id", userId).order("created_at").order("id"),
    admin.from("profiles").select("last_workspace_id").eq("user_id", userId).maybeSingle(),
  ]);
  if (ownedError) throw ownedError;
  if (membershipsError) throw membershipsError;
  if (profileError) throw profileError;
  const ownedList = owned || [];
  const memberList = memberships || [];
  const wanted = requestedId || String(profile?.last_workspace_id || "");
  let ownedWorkspace = ownedList.find((row) => row.id === wanted);
  let member = ownedWorkspace ? undefined : memberList.find((row) => row.workspace_id === wanted);
  if (!ownedWorkspace && !member && !requestedId) {
    ownedWorkspace = ownedList[0];
    member = ownedWorkspace ? undefined : memberList[0];
  }
  if (ownedWorkspace) {
    const { data: subscription, error } = await admin.from("workspace_subscriptions")
      .select("status,current_period_end,plan").eq("workspace_id", ownedWorkspace.id).maybeSingle();
    if (error) throw error;
    const premiumActive = subscription?.status === "active" && Date.parse(subscription.current_period_end || "") > Date.now();
    return { workspace: ownedWorkspace, isOwner: true, member: null, premiumActive, plan: premiumActive ? String(subscription?.plan || "") : "free" };
  }
  if (!member) return { workspace: null, isOwner: false, member: null, premiumActive: false, plan: "free" };
  const [{ data: workspace, error: workspaceError }, { data: subscription, error: subscriptionError }] = await Promise.all([
    admin.from("workspaces").select("id,name,created_at,owner_id").eq("id", member.workspace_id).maybeSingle(),
    admin.from("workspace_subscriptions").select("status,current_period_end,plan").eq("workspace_id", member.workspace_id).maybeSingle(),
  ]);
  if (workspaceError) throw workspaceError;
  if (subscriptionError) throw subscriptionError;
  const premiumActive = subscription?.status === "active" && Date.parse(subscription.current_period_end || "") > Date.now();
  const safeMember = {
    id: member.id,
    userId: member.user_id,
    email: member.member_email,
    can_flows: member.can_flows,
    can_applicants: member.can_applicants,
    can_manage_team: member.can_manage_team,
    can_customize_stages: member.can_customize_stages,
    can_view_reports: member.can_view_reports,
    can_diversity: member.can_diversity,
    can_manage_companies: member.can_manage_companies,
    can_workflows: member.can_workflows,
    created_at: member.created_at,
  };
  return { workspace: workspace ? { id: workspace.id, name: workspace.name, created_at: workspace.created_at, owner_id: workspace.owner_id } : null, isOwner: false, member: safeMember, premiumActive, plan: premiumActive ? String(subscription?.plan || "") : "free" };
}

async function handle(req: Request): Promise<Response> {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Use POST for this endpoint.");
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This application origin is not allowed.");
  if (!admin || !publicKey) return fail(req, 500, "Team service is not configured.");
  const suppliedKey = req.headers.get("apikey") || req.headers.get("x-api-key") || "";
  if (suppliedKey !== publicKey) return fail(req, 401, "Invalid application client.");
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 20_000) return fail(req, 413, "The team request is too large.");
    body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request");
  } catch { return fail(req, 400, "The team request is invalid."); }
  // The workspace the person is working in (several are possible). Optional: an older app version does not send it.
  const requestedWorkspaceId = body.workspaceId == null ? "" : cleanText(body.workspaceId, 64);
  if (requestedWorkspaceId && !UUID_RE.test(requestedWorkspaceId)) return fail(req, 400, "Choose a valid workspace.");

  if (body.action === "previewInvitation") {
    const token = cleanText(body.token, 128);
    if (!TOKEN_RE.test(token)) return fail(req, 400, "This invitation link is invalid.");
    const hash = await sha256Hex(token);
    const { data: invitation, error } = await admin.from("workspace_invitations")
      .select("workspace_id,invited_email,expires_at,status").eq("token_hash", hash).maybeSingle();
    if (error) return fail(req, 503, "This invitation could not be checked.");
    if (!invitation || invitation.status !== "pending" || Date.parse(invitation.expires_at) <= Date.now()) {
      return fail(req, 404, "This invitation has expired, been revoked, or was already used.");
    }
    const [{ data: workspace, error: workspaceError }, { data: subscription, error: subscriptionError }] = await Promise.all([
      admin.from("workspaces").select("name").eq("id", invitation.workspace_id).maybeSingle(),
      admin.from("workspace_subscriptions").select("status,current_period_end").eq("workspace_id", invitation.workspace_id).maybeSingle(),
    ]);
    if (workspaceError || subscriptionError) return fail(req, 503, "This invitation could not be checked.");
    const premiumActive = subscription?.status === "active" && Date.parse(subscription.current_period_end || "") > Date.now();
    if (!premiumActive || !workspace) return fail(req, 403, "This workspace no longer has an active plan. Ask its owner to restore it.");
    return response(req, 200, { workspaceName: workspace.name, invitedEmail: invitation.invited_email, expiresAt: invitation.expires_at });
  }

  const auth = await authenticate(req);
  if (auth instanceof Response) return auth;
  const { user, userClient } = auth;

  try {
    if (body.action === "context") {
      const context = await getWorkspaceContext(user.id, requestedWorkspaceId);
      return response(req, 200, { ...context, isMember: Boolean(context.member), canCreateWorkspace: !context.workspace });
    }

    // Every workspace the person belongs to (the database function checks who is asking), oldest first.
    if (body.action === "listWorkspaces") {
      const { data, error } = await userClient.rpc("list_my_workspaces");
      if (error) return fail(req, 400, error.message || "Your workspaces could not be loaded.");
      return response(req, 200, { workspaces: data || [] });
    }

    if (body.action === "setLastWorkspace") {
      if (!requestedWorkspaceId) return fail(req, 400, "Choose a workspace.");
      const { error } = await userClient.rpc("set_last_workspace", { p_workspace_id: requestedWorkspaceId });
      if (error) return fail(req, 403, error.message || "That workspace could not be selected.");
      return response(req, 200, { selected: true });
    }

    // Only the owner can rename (the database function enforces it).
    if (body.action === "renameWorkspace") {
      if (!requestedWorkspaceId) return fail(req, 400, "Choose a workspace.");
      const { data, error } = await userClient.rpc("rename_workspace", { p_workspace_id: requestedWorkspaceId, p_name: cleanText(body.name, 120) });
      if (error) return fail(req, 400, error.message || "The workspace could not be renamed.");
      return response(req, 200, { workspace: data });
    }

    if (body.action === "acceptInvitation") {
      if (!user.email_confirmed_at) return fail(req, 403, "Confirm the invited email address before joining this workspace.");
      const token = cleanText(body.token, 128);
      if (!TOKEN_RE.test(token)) return fail(req, 400, "This invitation link is invalid.");
      const { data, error } = await userClient.rpc("accept_team_invitation", { p_token_hash: await sha256Hex(token) });
      if (error) return fail(req, 403, error.message || "The invitation could not be accepted.");
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.workspace_id) return fail(req, 503, "The team invitation could not be confirmed.");
      const userMetadata = { ...(auth.user.user_metadata || {}), pathway_team_invite_pending: false, pathway_team_invite_hash: "" };
      try { await admin.auth.admin.updateUserById(user.id, { user_metadata: userMetadata }); } catch { /* membership is authoritative; invite token is already single-use */ }
      return response(req, 200, { accepted: true, workspaceId: result.workspace_id, workspaceName: result.workspace_name });
    }

    if (body.action === "acceptPendingInvitation") {
      if (!user.email_confirmed_at) return fail(req, 403, "Confirm your email address before joining a workspace.");
      if (user.user_metadata?.pathway_team_invite_pending !== true) {
        return response(req, 200, { accepted: false, reason: "no_pending_invitation" });
      }
      const email = cleanText(user.email).toLowerCase();
      if (!email) return fail(req, 403, "The confirmed account email could not be verified.");
      // Several pending invitations for the same address are possible now (one per workspace): take the one the person signed up with,
      // when the sign-up stored it, otherwise the newest.
      const signedUpWith = String(user.user_metadata?.pathway_team_invite_hash || "");
      let pending = admin.from("workspace_invitations")
        .select("token_hash").eq("invited_email", email).eq("status", "pending")
        .gt("expires_at", new Date().toISOString());
      if (TOKEN_RE.test(signedUpWith)) pending = pending.eq("token_hash", signedUpWith);
      const { data: pendingRows, error: invitationError } = await pending.order("created_at", { ascending: false }).limit(1);
      const invitation = pendingRows?.[0];
      if (invitationError) return fail(req, 503, "The pending workspace invitation could not be checked.");
      if (!invitation) {
        const userMetadata = { ...(user.user_metadata || {}), pathway_team_invite_pending: false, pathway_team_invite_hash: "" };
        try { await admin.auth.admin.updateUserById(user.id, { user_metadata: userMetadata }); } catch { /* marker is advisory; no invitation remains */ }
        return response(req, 200, { accepted: false, reason: "no_pending_invitation" });
      }
      const { data, error } = await userClient.rpc("accept_team_invitation", { p_token_hash: invitation.token_hash });
      if (error) return fail(req, 403, error.message || "The invitation could not be accepted.");
      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.workspace_id) return fail(req, 503, "The team invitation could not be confirmed.");
      const userMetadata = { ...(user.user_metadata || {}), pathway_team_invite_pending: false, pathway_team_invite_hash: "" };
      try { await admin.auth.admin.updateUserById(user.id, { user_metadata: userMetadata }); } catch { /* membership is authoritative; invitation is single-use */ }
      return response(req, 200, { accepted: true, workspaceId: result.workspace_id, workspaceName: result.workspace_name });
    }

    const context = await getWorkspaceContext(user.id, requestedWorkspaceId);
    if (!context.workspace && requestedWorkspaceId) return fail(req, 403, "You do not belong to this workspace.");
    if (!context.workspace) return fail(req, 403, "This account does not belong to a workspace. Accept a team invitation or create your own workspace first.");
    const workspaceId = context.workspace.id;
    const isOwner = context.isOwner;
    // A workspace scheduled for deletion (plano-exclusao-agendada.md) has no team management: nobody invites, changes or re-sends anything.
    const { data: frozen, error: frozenError } = await admin.rpc("workspace_is_frozen", { p_workspace_id: workspaceId });
    if (frozenError) throw frozenError;
    const canManage = frozen !== true && (isOwner || (context.premiumActive && Boolean(context.member?.can_manage_team)));
    const requireManager = () => canManage || fail(req, 403, "You do not have permission to manage this team.");

    if (body.action === "createInvitation") {
      const permissionDenied = requireManager();
      if (permissionDenied instanceof Response) return permissionDenied;
      if (!context.premiumActive) return fail(req, 403, "An active plan is required to invite team members.");
      let appUrl: URL;
      try { appUrl = new URL(cleanText(body.appUrl, 500)); }
      catch { return fail(req, 400, "The Nellio return address is invalid."); }
      if (!APP_ORIGINS.has(appUrl.origin) || appUrl.username || appUrl.password || appUrl.search || appUrl.hash || !/(?:^|\/)(?:index\.html|pathway\/)?$/.test(appUrl.pathname)) {
        return fail(req, 400, "The Nellio return address is not allowed.");
      }
      const email = cleanText(body.email).toLowerCase();
      const permissions = normalizePermissions(body.permissions);
      const token = createInviteToken();
      const { data, error } = await userClient.rpc("create_team_invitation", {
        p_workspace_id: workspaceId,
        p_email: email,
        p_token_hash: await sha256Hex(token),
        p_encrypted_token: await encryptInviteToken(token),
        p_can_flows: permissions.can_flows,
        p_can_applicants: permissions.can_applicants,
        p_can_manage_team: permissions.can_manage_team,
        p_can_customize_stages: permissions.can_customize_stages,
        p_can_view_reports: permissions.can_view_reports,
        p_can_diversity: permissions.can_diversity,
        p_can_manage_companies: permissions.can_manage_companies,
        p_can_workflows: permissions.can_workflows,
      });
      if (error) return fail(req, 400, error.message || "The invitation could not be created.");
      const invitation = (Array.isArray(data) ? data[0] : data) as { invitation_id?: string; expires_at?: string } | null;
      const inviteUrl = new URL(appUrl.href);
      inviteUrl.hash = `team-invite=${token}`;
      const emailSent = invitation?.invitation_id
        ? await sendTeamInviteEmail(invitation.invitation_id, email, inviteUrl.href, String(invitation.expires_at || ""), String(context.workspace.name || ""), user)
        : false;
      // The link is NOT returned: only the invitee receives it, by e-mail.
      return response(req, 200, { invitation, emailSent });
    }

    if (body.action === "resendInvitation") {
      const permissionDenied = requireManager();
      if (permissionDenied instanceof Response) return permissionDenied;
      if (!context.premiumActive) return fail(req, 403, "An active plan is required to invite team members.");
      const invitationId = cleanText(body.invitationId, 64);
      if (!UUID_RE.test(invitationId)) return fail(req, 400, "Choose a valid invitation.");
      let appUrl: URL;
      try { appUrl = new URL(cleanText(body.appUrl, 500)); }
      catch { return fail(req, 400, "The Nellio return address is invalid."); }
      if (!APP_ORIGINS.has(appUrl.origin) || appUrl.username || appUrl.password || appUrl.search || appUrl.hash || !/(?:^|\/)(?:index\.html|pathway\/)?$/.test(appUrl.pathname)) {
        return fail(req, 400, "The Nellio return address is not allowed.");
      }
      const { data: existing, error: lookupError } = await admin.from("workspace_invitations")
        .select("id,invited_email,expires_at,token_hash,encrypted_token").eq("id", invitationId).eq("workspace_id", workspaceId).eq("status", "pending")
        .gt("expires_at", new Date().toISOString()).maybeSingle();
      if (lookupError) return fail(req, 503, "The pending invitation could not be checked.");
      if (!existing) return fail(req, 404, "This invitation is no longer pending. Refresh the page and try again.");
      let token = "";
      let refreshed = false;
      if (existing.encrypted_token) {
        try { token = await decryptInviteToken(existing.encrypted_token); } catch { /* upgrade unverifiable legacy/corrupt rows with a fresh secret */ }
      }
      if (!token) {
        token = createInviteToken();
        const { data, error } = await admin.from("workspace_invitations").update({
          token_hash: await sha256Hex(token), encrypted_token: await encryptInviteToken(token),
        }).eq("id", invitationId).eq("workspace_id", workspaceId).eq("status", "pending")
          .eq("token_hash", existing.token_hash).gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
        if (error) return fail(req, 503, "The invitation e-mail could not be prepared.");
        if (!data) return fail(req, 409, "This invitation changed before its e-mail could be prepared. Refresh and try again.");
        refreshed = true;
      }
      const inviteUrl = new URL(appUrl.href);
      inviteUrl.hash = `team-invite=${token}`;
      const emailSent = await sendTeamInviteEmail(invitationId, String(existing.invited_email), inviteUrl.href, String(existing.expires_at), String(context.workspace.name || ""), user);
      if (!emailSent) return fail(req, 503, "The invitation e-mail could not be sent. Try again in a few minutes.");
      return response(req, 200, { emailSent, refreshed });
    }

    if (body.action === "listTeam") {
      if (!isOwner && !context.premiumActive) {
        return response(req, 200, {
          workspace: { id: context.workspace.id, name: context.workspace.name }, isOwner: false,
          premiumActive: false, canManage: false, members: [], invitations: [], seatsUsed: 0, seatLimit: 3,
        });
      }
      if (!canManage) {
        return response(req, 200, {
          workspace: { id: context.workspace.id, name: context.workspace.name }, isOwner: false,
          premiumActive: true, canManage: false, members: [],
          invitations: [], seatsUsed: 0, seatLimit: 3,
        });
      }
      const [membersResult, invitesResult, ownerResult] = await Promise.all([
        admin.from("workspace_members").select("id,user_id,member_email,can_flows,can_applicants,can_manage_team,can_customize_stages,can_view_reports,can_diversity,can_manage_companies,can_workflows,created_at").eq("workspace_id", workspaceId).order("created_at"),
        admin.from("workspace_invitations").select("id,invited_email,can_flows,can_applicants,can_manage_team,can_customize_stages,can_view_reports,can_diversity,can_manage_companies,can_workflows,status,expires_at,created_at").eq("workspace_id", workspaceId).eq("status", "pending").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }),
        isOwner ? Promise.resolve({ data: { user: { email: user.email || null } }, error: null }) : admin.auth.admin.getUserById(context.workspace.owner_id),
      ]);
      if (membersResult.error || invitesResult.error) return fail(req, 503, "Team members could not be loaded.");
      if (ownerResult.error) return fail(req, 503, "The workspace owner could not be loaded.");
      const pendingCount = invitesResult.data?.length || 0;
      return response(req, 200, {
        workspace: { id: context.workspace.id, name: context.workspace.name },
        owner: { userId: context.workspace.owner_id, email: ownerResult.data.user?.email || null },
        isOwner, premiumActive: context.premiumActive, canManage: true,
        members: membersResult.data || [],
        invitations: invitesResult.data || [],
        seatsUsed: (membersResult.data?.length || 0) + pendingCount,
        seatLimit: seatLimitFor(context.plan),
      });
    }

    if (body.action === "updateMemberPermissions") {
      const permissionDenied = requireManager();
      if (permissionDenied instanceof Response) return permissionDenied;
      const memberId = cleanText(body.memberId, 64);
      if (!UUID_RE.test(memberId)) return fail(req, 400, "Choose a valid team member.");
      const p = normalizePermissions(body.permissions);
      const { data, error } = await userClient.rpc("update_team_member_permissions", {
        p_workspace_id: workspaceId, p_member_id: memberId,
        p_can_flows: p.can_flows, p_can_applicants: p.can_applicants, p_can_manage_team: p.can_manage_team,
        p_can_customize_stages: p.can_customize_stages, p_can_view_reports: p.can_view_reports, p_can_diversity: p.can_diversity, p_can_manage_companies: p.can_manage_companies, p_can_workflows: p.can_workflows,
      });
      if (error) return fail(req, 400, error.message || "Permissions could not be saved.");
      return response(req, 200, { updated: Boolean(data) });
    }

    if (body.action === "updateInvitationPermissions") {
      const permissionDenied = requireManager();
      if (permissionDenied instanceof Response) return permissionDenied;
      const invitationId = cleanText(body.invitationId, 64);
      if (!UUID_RE.test(invitationId)) return fail(req, 400, "Choose a valid invitation.");
      const p = normalizePermissions(body.permissions);
      const { data, error } = await admin.from("workspace_invitations").update({
        can_flows: p.can_flows, can_applicants: p.can_applicants, can_manage_team: p.can_manage_team, can_customize_stages: p.can_customize_stages, can_view_reports: p.can_view_reports,
        ...(p.can_diversity === null ? {} : { can_diversity: p.can_diversity }),
        ...(p.can_manage_companies === null ? {} : { can_manage_companies: p.can_manage_companies }),
        ...(p.can_workflows === null ? {} : { can_workflows: p.can_workflows }),
      }).eq("id", invitationId).eq("workspace_id", workspaceId).eq("status", "pending").select("id").maybeSingle();
      if (error || !data) return fail(req, 400, "Pending invitation could not be updated.");
      return response(req, 200, { updated: true });
    }

    if (body.action === "revokeInvitation") {
      const permissionDenied = requireManager();
      if (permissionDenied instanceof Response) return permissionDenied;
      const invitationId = cleanText(body.invitationId, 64);
      if (!UUID_RE.test(invitationId)) return fail(req, 400, "Choose a valid invitation.");
      const { data, error } = await userClient.rpc("revoke_team_invitation", { p_workspace_id: workspaceId, p_invitation_id: invitationId });
      if (error) return fail(req, 400, error.message || "Invitation could not be revoked.");
      return response(req, 200, { revoked: Boolean(data) });
    }

    if (body.action === "removeMember") {
      const permissionDenied = requireManager();
      if (permissionDenied instanceof Response) return permissionDenied;
      const memberId = cleanText(body.memberId, 64);
      if (!UUID_RE.test(memberId)) return fail(req, 400, "Choose a valid team member.");
      const { data, error } = await userClient.rpc("remove_team_member", { p_workspace_id: workspaceId, p_member_id: memberId });
      if (error) return fail(req, 400, error.message || "Team member could not be removed.");
      return response(req, 200, { removed: Boolean(data) });
    }

    if (body.action === "leaveTeam") {
      if (isOwner) return fail(req, 403, "The workspace owner cannot leave their own team.");
      const { data, error } = await userClient.rpc("leave_workspace_team", { p_workspace_id: workspaceId });
      if (error) return fail(req, 400, error.message || "You could not leave this team.");
      return response(req, 200, { left: Boolean(data) });
    }

    return fail(req, 400, "Unknown team action.");
  } catch (error) {
    return fail(req, 500, error instanceof Error ? error.message : "The team request failed.");
  }
}

Deno.serve(handle);
