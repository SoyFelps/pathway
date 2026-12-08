// Pure rules of the culture fit test (no Deno, no network, so they can be unit-tested in Node): the statements, the checks of the funnel,
// the points, the fit and what the panel shows. Plan: D:\Pathway\plano-fit-cultural.md.
// The ids and dimensions are KEPT IDENTICAL to culture-statements.js (the browser, which holds the texts); a test checks.

export const STATEMENT_SET = "v1";

export const DIMENSIONS = ["innovation", "stability", "people", "results", "precision", "teamwork", "pace"] as const;
export type Dimension = typeof DIMENSIONS[number];

export const STATEMENTS: ReadonlyArray<{ id: string; dimension: Dimension }> = [
  { id: "inn_new_ideas", dimension: "innovation" },
  { id: "inn_suggest", dimension: "innovation" },
  { id: "inn_mistakes", dimension: "innovation" },
  { id: "inn_opportunities", dimension: "innovation" },
  { id: "inn_creativity", dimension: "innovation" },
  { id: "sta_processes", dimension: "stability" },
  { id: "sta_security", dimension: "stability" },
  { id: "sta_planned", dimension: "stability" },
  { id: "sta_rules", dimension: "stability" },
  { id: "sta_long_term", dimension: "stability" },
  { id: "peo_differences", dimension: "people" },
  { id: "peo_balance", dimension: "people" },
  { id: "peo_feedback", dimension: "people" },
  { id: "peo_fairness", dimension: "people" },
  { id: "peo_growth", dimension: "people" },
  { id: "res_goals", dimension: "results" },
  { id: "res_recognition", dimension: "results" },
  { id: "res_expectations", dimension: "results" },
  { id: "res_ownership", dimension: "results" },
  { id: "res_pay", dimension: "results" },
  { id: "pre_detail", dimension: "precision" },
  { id: "pre_quality", dimension: "precision" },
  { id: "pre_data", dimension: "precision" },
  { id: "pre_organized", dimension: "precision" },
  { id: "pre_careful", dimension: "precision" },
  { id: "team_communication", dimension: "teamwork" },
  { id: "team_collaboration", dimension: "teamwork" },
  { id: "team_friends", dimension: "teamwork" },
  { id: "team_sharing", dimension: "teamwork" },
  { id: "team_belonging", dimension: "teamwork" },
  { id: "pace_fast", dimension: "pace" },
  { id: "pace_autonomy", dimension: "pace" },
  { id: "pace_dynamic", dimension: "pace" },
  { id: "pace_competition", dimension: "pace" },
  { id: "pace_initiative", dimension: "pace" },
  { id: "pace_challenges", dimension: "pace" },
];
const IDS = new Set(STATEMENTS.map((s) => s.id));

/** The five steps of the funnel, in order: the list each one picks from and how many it keeps. */
export const STEPS = [
  { key: "most12", from: "all", count: 12 },
  { key: "most6", from: "most12", count: 6 },
  { key: "most3", from: "most6", count: 3 },
  { key: "least6", from: "rest", count: 6 },
  { key: "least3", from: "least6", count: 3 },
] as const;
export type StepKey = typeof STEPS[number]["key"];
export type Funnel = Record<StepKey, string[]>;

/** Levels of the fit (owner decision 2026-12-07, calibrated on staging the same day: 40 real tests + simulation; review after ~50 real answers). */
export const HIGH_FIT = 0.4;
export const MEDIUM_FIT = 0.25;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EMAIL_RE = /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[^\s@<>",;:()[\]\\]{2,}$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** The list a step picks from, given the steps before it. */
export function optionsOf(step: StepKey, done: Partial<Funnel>): string[] {
  const all = STATEMENTS.map((s) => s.id);
  const def = STEPS.find((s) => s.key === step)!;
  if (def.from === "all") return all;
  if (def.from === "rest") { const most = new Set(done.most12 || []); return all.filter((id) => !most.has(id)); }
  return [...(done[def.from as StepKey] || [])];
}

/** Checks one step against the steps before it: the right count, no repeats, only ids of the list it picks from. */
export function checkStep(step: StepKey, picked: unknown, done: Partial<Funnel>): Parsed<string[]> {
  const def = STEPS.find((s) => s.key === step);
  if (!def) return { ok: false, error: "Send a valid request." };
  if (!Array.isArray(picked) || picked.some((id) => typeof id !== "string")) return { ok: false, error: "Send a valid request." };
  const ids = [...new Set(picked as string[])];
  if (ids.length !== picked.length || ids.length !== def.count) return { ok: false, error: "Choose the number of statements asked for." };
  const allowed = new Set(optionsOf(step, done));
  if (!ids.every((id) => IDS.has(id) && allowed.has(id))) return { ok: false, error: "Send a valid request." };
  return { ok: true, value: ids };
}

/** Checks the whole funnel, step by step. */
export function checkFunnel(value: unknown): Parsed<Funnel> {
  if (!value || typeof value !== "object") return { ok: false, error: "Send a valid request." };
  const done: Partial<Funnel> = {};
  for (const step of STEPS) {
    const checked = checkStep(step.key, (value as Record<string, unknown>)[step.key], done);
    if (!checked.ok) return checked;
    done[step.key] = checked.value;
  }
  return { ok: true, value: done as Funnel };
}

/** The steps answered so far (for "save progress"): a prefix of the funnel; anything after a broken step is dropped. */
export function cleanProgress(value: unknown): Partial<Funnel> {
  const out: Partial<Funnel> = {};
  if (!value || typeof value !== "object") return out;
  for (const step of STEPS) {
    const checked = checkStep(step.key, (value as Record<string, unknown>)[step.key], out);
    if (!checked.ok) break;
    out[step.key] = checked.value;
  }
  return out;
}

/** Points of every statement: top 3 = +3, 4th-6th = +2, 7th-12th = +1, not chosen = 0, 4th-6th least = -2, 3 least = -3. */
export function pointsOf(f: Funnel): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of STATEMENTS) out[s.id] = 0;
  for (const id of f.most12) out[id] = 1;
  for (const id of f.most6) out[id] = 2;
  for (const id of f.most3) out[id] = 3;
  for (const id of f.least6) out[id] = -2;
  for (const id of f.least3) out[id] = -3;
  return out;
}

/** Average points of each dimension, rounded to 2 decimals (from -3 to 3). */
export function dimensionsOf(points: Record<string, number>): Record<Dimension, number> {
  const out = {} as Record<Dimension, number>;
  for (const d of DIMENSIONS) {
    const items = STATEMENTS.filter((s) => s.dimension === d);
    out[d] = Math.round((items.reduce((sum, s) => sum + (Number(points[s.id]) || 0), 0) / items.length) * 100) / 100;
  }
  return out;
}

/** Pearson correlation of two point lists over every statement (the fit of the OCP). Both come from the same funnel, so neither is flat. */
export function correlation(a: Record<string, number>, b: Record<string, number>): number {
  const xs = STATEMENTS.map((s) => Number(a[s.id]) || 0);
  const ys = STATEMENTS.map((s) => Number(b[s.id]) || 0);
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  if (!sxx || !syy) return 0;
  return Math.round((sxy / Math.sqrt(sxx * syy)) * 1000) / 1000;
}

export function levelOf(r: number): "high" | "medium" | "low" {
  return r >= HIGH_FIT ? "high" : r >= MEDIUM_FIT ? "medium" : "low";
}

/** Valid company points (from culture_profiles.scores): every statement with a whole number from -3 to 3. */
export function validScores(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== "object") return false;
  return STATEMENTS.every((s) => Number.isInteger((value as Record<string, unknown>)[s.id]) && Math.abs((value as Record<string, number>)[s.id]) <= 3);
}

export interface FitResult {
  score: number;
  level: "high" | "medium" | "low";
  result: {
    dimensions: { company: Record<Dimension, number>; candidate: Record<Dimension, number> };
    /** statements both sides hold important (2 or 3 points each), strongest first, at most 5 */
    common: string[];
    /** statements one side values much more than the other (3 points apart or more), biggest gap first, at most 5 */
    talk: Array<{ id: string; company: number; candidate: number }>;
    /** what the candidate chose as most and least important (top 3 and the 3 least) */
    candidateTop: string[];
    candidateLeast: string[];
  };
}

export function fitOf(company: Record<string, number>, candidateFunnel: Funnel): FitResult {
  const candidate = pointsOf(candidateFunnel);
  const score = correlation(company, candidate);
  const order = new Map(STATEMENTS.map((s, i) => [s.id, i]));
  const common = STATEMENTS.map((s) => s.id)
    .filter((id) => company[id] >= 2 && candidate[id] >= 2)
    .sort((x, y) => (company[y] + candidate[y]) - (company[x] + candidate[x]) || order.get(x)! - order.get(y)!)
    .slice(0, 5);
  const talk = STATEMENTS.map((s) => ({ id: s.id, company: company[s.id], candidate: candidate[s.id] }))
    .filter((item) => Math.abs(item.company - item.candidate) >= 3)
    .sort((x, y) => Math.abs(y.company - y.candidate) - Math.abs(x.company - x.candidate) || order.get(x.id)! - order.get(y.id)!)
    .slice(0, 5);
  return {
    score,
    level: levelOf(score),
    result: {
      dimensions: { company: dimensionsOf(company), candidate: dimensionsOf(candidate) },
      common,
      talk,
      candidateTop: [...candidateFunnel.most3],
      candidateLeast: [...candidateFunnel.least3],
    },
  };
}

/** A random order of the statements for one person (kept, so the cards do not jump around between visits). */
export function shuffledIds(random: () => number = Math.random): string[] {
  const ids = STATEMENTS.map((s) => s.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A new secret for a page link: 32 random bytes. Only its hash is stored. */
export function newToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** SHA-256 of the secret, in hex (64 characters), as stored in culture_tokens.token_hash. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A token is 43 characters of base64url; anything else is refused before it reaches the database. */
export function looksLikeToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Saved answers (only with the candidate's consent) can be reused for 6 calendar months from the questionnaire they came from. */
export const PROFILE_MONTHS = 6;
export function profileExpiry(completedAt: Date): Date {
  const d = new Date(completedAt.getTime());
  d.setUTCMonth(d.getUTCMonth() + PROFILE_MONTHS);
  return d;
}
