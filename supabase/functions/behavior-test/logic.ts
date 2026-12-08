// Pure rules of the behavioral profile test (no Deno, no network, so they can be unit-tested in Node): the pairs, the order and sides of
// each person, the checks of the answers, the positions on the 7 spectra, the bands and the coherence check.
// Plan: D:\Pathway\plano-teste-comportamental.md. The ids and spectra are KEPT IDENTICAL to behavior-statements.js (the browser, which holds
// the texts); a test checks.

export const STATEMENT_SET = "v1";

/** The 7 spectra: the first style is the LEFT side of every pair, the second the RIGHT side. */
export const SPECTRA = ["org", "social", "decision", "collab", "change", "comm", "risk"] as const;
export type Spectrum = typeof SPECTRA[number];
export const PAIRS_PER_SPECTRUM = 6;

/** The 42 scored pairs (spectrum_1..6) and the 4 coherence pairs (each repeats the idea of one scored pair, never scored). */
export const PAIRS: ReadonlyArray<{ id: string; spectrum: Spectrum; check?: string }> = [
  ...SPECTRA.flatMap((spectrum) => Array.from({ length: PAIRS_PER_SPECTRUM }, (_, i) => ({ id: `${spectrum}_${i + 1}`, spectrum }))),
  { id: "check_org", spectrum: "org", check: "org_1" },
  { id: "check_social", spectrum: "social", check: "social_1" },
  { id: "check_decision", spectrum: "decision", check: "decision_1" },
  { id: "check_comm", spectrum: "comm", check: "comm_1" },
];
const PAIR_IDS = new Set(PAIRS.map((p) => p.id));
const CHECKS = PAIRS.filter((p) => p.check);

/** Bands of a position from -100 (fully the left style) to +100 (fully the right style). To calibrate on staging. */
export const STRONG = 50;
export const LIGHT = 20;
export type Band = "left_strong" | "left_light" | "balanced" | "right_light" | "right_strong";

/** A saved profile can be reused for 6 months after the test it came from (owner decision 2026-12-07). */
export const PROFILE_MONTHS = 6;
/** The candidate keeps seeing their profile through the link for 7 days after finishing. */
export const VIEW_DAYS_AFTER = 7;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EMAIL_RE = /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[^\s@<>",;:()[\]\\]{2,}$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
/** One pair as shown to a person: `s` = 1 when the sides are swapped (the right style shown on the left). */
export type OrderItem = { id: string; s: 0 | 1 };
/** Answers as clicked on the screen: 1 = much the statement on the left ... 3 = equal ... 5 = much the statement on the right. */
export type Answers = Record<string, number>;

export interface SpectrumResult { position: number; band: Band }
export interface BehaviorResult {
  set: string;
  spectra: Record<Spectrum, SpectrumResult>;
  /** false when the answers look careless (see coherenceOf); the team sees a note, the candidate never does */
  coherent: boolean;
  flags: Array<"checks" | "same_answers">;
}

/** A random order of the pairs for one person, each with a random side; a coherence pair always shows the sides the other way round
 * from the pair it repeats, and never right next to it. Kept, so the pairs do not jump around between visits. */
export function shuffledOrder(random: () => number = Math.random): OrderItem[] {
  const ids = PAIRS.map((p) => p.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  // keep a coherence pair at least 5 places away from the pair it repeats
  for (const c of CHECKS) {
    const at = () => [ids.indexOf(c.id), ids.indexOf(c.check!)];
    let [ci, oi] = at();
    for (let tries = 0; Math.abs(ci - oi) < 5 && tries < ids.length; tries++) {
      const target = (oi + 5 + tries) % ids.length;
      [ids[ci], ids[target]] = [ids[target], ids[ci]];
      [ci, oi] = at();
    }
  }
  const sides: Record<string, 0 | 1> = {};
  for (const id of ids) if (!PAIRS.find((p) => p.id === id)!.check) sides[id] = random() < 0.5 ? 0 : 1;
  for (const c of CHECKS) sides[c.id] = sides[c.check!] ? 0 : 1;
  return ids.map((id) => ({ id, s: sides[id] }));
}

/** A stored order is every pair exactly once, each with a side of 0 or 1. */
export function validOrder(value: unknown): value is OrderItem[] {
  if (!Array.isArray(value) || value.length !== PAIRS.length) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" || !PAIR_IDS.has(item.id) || (item.s !== 0 && item.s !== 1) || seen.has(item.id)) return false;
    seen.add(item.id);
  }
  return true;
}

const validAnswer = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;

/** Every pair answered with a whole number from 1 to 5, and nothing else. */
export function checkAnswers(value: unknown): Parsed<Answers> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: "Send a valid request." };
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.some(([id, v]) => !PAIR_IDS.has(id) || !validAnswer(v))) return { ok: false, error: "Send a valid request." };
  if (entries.length !== PAIRS.length) return { ok: false, error: "Answer every pair of statements." };
  return { ok: true, value: Object.fromEntries(entries) as Answers };
}

/** The answers given so far (for "save progress"): anything invalid is dropped. */
export function cleanProgress(value: unknown): Answers {
  const out: Answers = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [id, v] of Object.entries(value as Record<string, unknown>)) if (PAIR_IDS.has(id) && validAnswer(v)) out[id] = v as number;
  return out;
}

/** An answer turned into points toward the RIGHT style of its spectrum (-2..+2), undoing the swap of the sides. */
export function towardRight(answer: number, swapped: 0 | 1 | boolean): number {
  const screen = answer - 3;
  return (swapped ? -screen : screen) || 0;
}

export function bandOf(position: number): Band {
  if (position <= -STRONG) return "left_strong";
  if (position <= -LIGHT) return "left_light";
  if (position < LIGHT) return "balanced";
  if (position < STRONG) return "right_light";
  return "right_strong";
}

/** Careless answers: (1) two or more coherence pairs answered on opposite sides of the pair they repeat, at least one of the two strongly,
 * or (2) 90% or more of all answers are the same button. */
export function coherenceOf(order: OrderItem[], answers: Answers): { coherent: boolean; flags: BehaviorResult["flags"] } {
  const side = new Map(order.map((o) => [o.id, o.s]));
  let opposite = 0;
  for (const c of CHECKS) {
    const a = towardRight(answers[c.check!], side.get(c.check!)!);
    const b = towardRight(answers[c.id], side.get(c.id)!);
    if (a * b < 0 && Math.abs(a) + Math.abs(b) >= 3) opposite++;
  }
  const counts = new Map<number, number>();
  for (const v of Object.values(answers)) counts.set(v, (counts.get(v) || 0) + 1);
  const most = Math.max(0, ...counts.values());
  const flags: BehaviorResult["flags"] = [];
  if (opposite >= 2) flags.push("checks");
  if (most >= Math.ceil(PAIRS.length * 0.9)) flags.push("same_answers");
  return { coherent: flags.length === 0, flags };
}

/** The profile: for each spectrum the mean of its 6 scored pairs, as -100..+100 (whole number), and its band; plus the coherence. */
export function resultOf(order: OrderItem[], answers: Answers): BehaviorResult {
  const side = new Map(order.map((o) => [o.id, o.s]));
  const spectra = {} as Record<Spectrum, SpectrumResult>;
  for (const spectrum of SPECTRA) {
    const items = PAIRS.filter((p) => p.spectrum === spectrum && !p.check);
    const mean = items.reduce((sum, p) => sum + towardRight(answers[p.id], side.get(p.id)!), 0) / items.length;
    const position = Math.round(mean * 50) || 0;
    spectra[spectrum] = { position, band: bandOf(position) };
  }
  return { set: STATEMENT_SET, spectra, ...coherenceOf(order, answers) };
}

const BANDS = new Set<Band>(["left_strong", "left_light", "balanced", "right_light", "right_strong"]);
/** A stored result (behavior_profiles.result, to be reused) has every spectrum with a position and the band that position gives. */
export function validResult(value: unknown): value is BehaviorResult {
  if (!value || typeof value !== "object") return false;
  const r = value as BehaviorResult;
  if (r.set !== STATEMENT_SET || !r.spectra || typeof r.spectra !== "object" || typeof r.coherent !== "boolean" || !Array.isArray(r.flags)) return false;
  return SPECTRA.every((s) => {
    const item = r.spectra[s];
    return item && Number.isInteger(item.position) && Math.abs(item.position) <= 100 && BANDS.has(item.band) && bandOf(item.position) === item.band;
  });
}

/** What the CANDIDATE sees of a result: the spectra only (never the coherence note). */
export function candidateView(result: BehaviorResult): { spectra: BehaviorResult["spectra"] } {
  return { spectra: result.spectra };
}

/** The date a saved profile stops being reusable: 6 calendar months after the test it came from. */
export function profileExpiry(completedAt: Date): Date {
  const d = new Date(completedAt.getTime());
  d.setUTCMonth(d.getUTCMonth() + PROFILE_MONTHS);
  return d;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A new secret for a page link: 32 random bytes. Only its hash is stored. */
export function newToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** SHA-256 of the secret, in hex (64 characters), as stored in behavior_tokens.token_hash. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A token is 43 characters of base64url; anything else is refused before it reaches the database. */
export function looksLikeToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}
