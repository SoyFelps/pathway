// Google Jobs helpers (plano-google-vagas.md, section 5): pure functions with no Deno or network access, so they can be tested in Node.

/** The public address of a job: https://nellio.app/apply.html?id=<published job id>. */
export function jobUrl(appUrl: string, publishedFlowId: string): string {
  return appUrl.replace(/\/?$/, "/") + "apply.html?id=" + encodeURIComponent(publishedFlowId);
}

/** The sitemap, in Google's plain-text format (one address per line, UTF-8): Supabase serves function answers as text/plain, so
 *  an XML sitemap would arrive with the wrong type. Only the job addresses: nothing about the company, the job or the workspace. */
export function sitemapText(appUrl: string, rows: Array<{ published_flow_id: string }>): string {
  return rows.map((row) => jobUrl(appUrl, row.published_flow_id)).join("\n") + (rows.length ? "\n" : "");
}

export interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }

/** Reads the service account JSON (the whole key file, pasted as one secret). null when it is missing or not a service account key. */
export function parseServiceAccount(raw: string | undefined | null): ServiceAccount | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value && value.type === "service_account" && typeof value.client_email === "string" && typeof value.private_key === "string") return value;
  } catch { /* not JSON */ }
  return null;
}

export function base64Url(bytes: Uint8Array | string): string {
  const data = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** The DER bytes of a PEM private key ("-----BEGIN PRIVATE KEY-----"). */
export function pemToDer(pem: string): Uint8Array {
  const body = pem.replace(/-----BEGIN [^-]+-----/, "").replace(/-----END [^-]+-----/, "").replace(/\s+/g, "");
  const binary = atob(body);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** The unsigned part of the JWT the service account sends to Google to get an access token for the Indexing API. */
export function jwtUnsigned(account: ServiceAccount, nowSeconds: number): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/indexing",
    aud: account.token_uri || "https://oauth2.googleapis.com/token",
    iat: nowSeconds,
    exp: nowSeconds + 3000,
  }));
  return header + "." + claims;
}
