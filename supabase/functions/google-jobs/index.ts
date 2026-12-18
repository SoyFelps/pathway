// Google Jobs (plano-google-vagas.md, section 5). verify_jwt OFF: both actions are harmless for anyone.
//  - POST {"action":"tick"} (every 5 minutes, google-jobs-tick): tells Google's Indexing API which job links were added/changed
//    (URL_UPDATED) or left (URL_DELETED), from the queue google_jobs_due(). Without the GOOGLE_INDEXING_SERVICE_ACCOUNT secret it runs in
//    DRY RUN mode: it records what it would have sent and never calls Google (staging has no secret on purpose).
//  - GET ?sitemap=1: the sitemap of the jobs on Google (plain text, one address per line), referenced by nellio.app/robots.txt.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { jobUrl, jwtUnsigned, base64Url, parseServiceAccount, pemToDer, sitemapText, type ServiceAccount } from "./google.ts";

function envJsonValue(name: string): string {
  try { return String(JSON.parse(Deno.env.get(name) || "{}").default || ""); } catch { return ""; }
}
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const APP_URL = (Deno.env.get("PATHWAY_APP_URL") || "https://nellio.app/").replace(/\/?$/, "/");
const account = parseServiceAccount(Deno.env.get("GOOGLE_INDEXING_SERVICE_ACCOUNT"));
// Google only accepts the real public site: anything else (no key, a localhost or http app address) is a dry run.
const LIVE = Boolean(account) && APP_URL.startsWith("https://") && !/localhost|127\.0\.0\.1/.test(APP_URL);
const BATCH = 50;
const admin = projectUrl && serviceKey
  ? createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

let cachedToken: { value: string; until: number } | null = null;
async function accessToken(key: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.until > Date.now() + 60_000) return cachedToken.value;
  const unsigned = jwtUnsigned(key, Math.floor(Date.now() / 1000));
  const cryptoKey = await crypto.subtle.importKey("pkcs8", pemToDer(key.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cryptoKey, new TextEncoder().encode(unsigned)));
  const response = await fetch(key.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + base64Url(signature) }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!response.ok || !data.access_token) throw new Error(`Google token refused (${response.status}): ${String(data.error_description || data.error || "").slice(0, 200)}`);
  cachedToken = { value: data.access_token, until: Date.now() + (Number(data.expires_in) || 3000) * 1000 };
  return data.access_token;
}

async function notify(token: string, url: string, type: string): Promise<{ ok: boolean; detail: string }> {
  const response = await fetch("https://indexing.googleapis.com/v3/urlNotifications:publish", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ url, type }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => ({})) as { error?: { message?: string } };
  // A "deleted" notice for a link Google never saw answers 404: the job is gone either way, so it counts as done.
  if (response.ok || (type === "URL_DELETED" && response.status === 404)) return { ok: true, detail: `HTTP ${response.status}` };
  return { ok: false, detail: `HTTP ${response.status}: ${String(data.error?.message || "").slice(0, 300)}` };
}

async function tick() {
  if (!admin) return json(500, { error: "Google Jobs is not configured." });
  const { data: due, error } = await admin.rpc("google_jobs_due", { p_limit: BATCH, p_daily_quota: 200 });
  if (error) { console.error("Google Jobs queue unavailable:", error.message); return json(503, { error: "The queue could not be read." }); }
  const rows = (due || []) as Array<{ published_flow_id: string; action: string; version: string | null }>;
  if (!rows.length) return json(200, { ok: true, sent: 0, mode: LIVE ? "live" : "dry_run" });
  let token = "";
  let tokenError = "";
  if (LIVE) { try { token = await accessToken(account!); } catch (failure) { tokenError = failure instanceof Error ? failure.message : "Google token failed"; } }
  let sent = 0, failed = 0;
  for (const row of rows) {
    const url = jobUrl(APP_URL, row.published_flow_id);
    let result: "ok" | "dry_run" | "error";
    let detail: string;
    if (!LIVE) { result = "dry_run"; detail = `would send ${row.action} ${url}`; console.log(`[dry run] ${row.action} ${url}`); }
    else if (tokenError) { result = "error"; detail = tokenError; }
    else {
      try { const answer = await notify(token, url, row.action); result = answer.ok ? "ok" : "error"; detail = answer.detail; }
      catch (failure) { result = "error"; detail = failure instanceof Error ? failure.name : "network error"; }
    }
    const { error: recordError } = await admin.rpc("google_jobs_record", { p_published_flow_id: row.published_flow_id, p_action: row.action, p_version: row.version, p_result: result, p_detail: detail });
    if (recordError) console.error("Google Jobs result could not be saved:", recordError.message);
    if (result === "error") { failed += 1; console.error(`Google Jobs ${row.action} failed: ${detail}`); } else sent += 1;
  }
  return json(200, { ok: true, sent, failed, mode: LIVE ? "live" : "dry_run" });
}

async function sitemap() {
  if (!admin) return new Response("Not configured", { status: 500 });
  const { data, error } = await admin.rpc("google_jobs_sitemap");
  if (error) { console.error("Google Jobs sitemap unavailable:", error.message); return new Response("Unavailable", { status: 503, headers: { "Cache-Control": "no-store" } }); }
  return new Response(sitemapText(APP_URL, (data || []) as Array<{ published_flow_id: string }>), {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.get("sitemap") === "1") return await sitemap();
  if (req.method !== "POST") return json(405, { error: "Use POST." });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json(400, { error: "Invalid request." }); }
  if (body.action === "tick") return await tick();
  return json(400, { error: "Unknown action." });
});
