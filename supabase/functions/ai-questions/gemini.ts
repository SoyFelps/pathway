import { buildQuestionRequest, cleanDescription, cleanExisting, descriptionIsEnough, isTooLongToUse, isTooSimilar, oneLine, parseModelAnswer } from "./logic.ts";

// Calls Google Gemini to write ONE interview question. Pinned models (never the moving "latest" alias), tried in order when Google says one is busy or slow.
// The small, cheap Flash-Lite goes first: on 2026-11-05 it was tested in staging against the same cases as 3.5 Flash (good questions, refuses vague or
// empty descriptions, ignores instructions hidden in the description, right language) and answers in about 3 s. The bigger models are the reserve. gemini-3.5-flash is
// NOT used: Google retired it (calls to it are redirected to 3.6 Flash), so 3.6 is named explicitly. 3.6 accepts "minimal" thinking (checked in staging 2026-11-05).
// "Thinking" stays minimal because the person is waiting for the answer.

export interface ModelChoice { name: string; thinkingLevel: string; timeoutMs: number }
export const MODEL_CHAIN: ModelChoice[] = [
  { name: "gemini-3.5-flash-lite", thinkingLevel: "minimal", timeoutMs: 15_000 },
  { name: "gemini-3.6-flash", thinkingLevel: "minimal", timeoutMs: 25_000 },
  { name: "gemini-3.8-flash", thinkingLevel: "low", timeoutMs: 25_000 },
];
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

/** Tokens of one Gemini answer (numbers only). Google bills the model's thinking as output. Used to measure what AI costs (AI credits, 2026-11-30). */
export interface UsageReport { model: string; inputText: number; inputAudio: number; output: number }
export interface GeminiOptions { apiKey: string; models?: ModelChoice[]; fetchFn?: typeof fetch; onUsage?: (report: UsageReport) => void }

const whole = (value: unknown): number => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0);
export function usageFrom(model: string, data: unknown): UsageReport {
  // deno-lint-ignore no-explicit-any
  const meta = (data as any)?.usageMetadata || {};
  const prompt = whole(meta.promptTokenCount);
  const details = Array.isArray(meta.promptTokensDetails) ? meta.promptTokensDetails : [];
  const audio = Math.min(prompt, details.reduce((sum: number, item: { modality?: string; tokenCount?: unknown }) => sum + (String(item?.modality).toUpperCase() === "AUDIO" ? whole(item?.tokenCount) : 0), 0));
  return { model, inputText: prompt - audio, inputAudio: audio, output: whole(meta.candidatesTokenCount) + whole(meta.thoughtsTokenCount) };
}

async function callGemini(request: { generationConfig: Record<string, unknown> }, options: GeminiOptions): Promise<unknown> {
  const chain = options.models && options.models.length ? options.models : MODEL_CHAIN;
  const fetchFn = options.fetchFn ?? fetch;
  let lastStatus = 0;
  for (const model of chain) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), model.timeoutMs);
    try {
      const response = await fetchFn(`${ENDPOINT}/${model.name}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": options.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ ...request, generationConfig: { ...request.generationConfig, thinkingConfig: { thinkingLevel: model.thinkingLevel } } }),
        signal: controller.signal,
      });
      if (response.ok) {
        const data = await response.json();
        try { options.onUsage?.(usageFrom(model.name, data)); } catch { /* measuring must never break the answer */ }
        return data;
      }
      lastStatus = response.status;
      if (!RETRY_STATUSES.has(response.status)) break; // a bad request will not get better with another model
    } catch {
      lastStatus = 0; // timeout or network problem: try the next model
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`gemini_http_${lastStatus}`); // only the status: never a body, a key or the job text
}

export type CreateResult =
  | { generated: true; question: string }
  | { generated: false; reason: "insufficient" | "similar" | "long" };

/**
 * The whole job: too little description means no call at all; the model may still decline; a question too close to an existing one gets one more try
 * and then "similar"; a question longer than 300 characters also gets one more try, then "long". It only ever returns a question the model really wrote.
 */
export async function createQuestion(input: { jobTitle: unknown; description: unknown; existing: unknown }, options: GeminiOptions): Promise<CreateResult> {
  const description = cleanDescription(input.description);
  if (!descriptionIsEnough(description)) return { generated: false, reason: "insufficient" };
  const existing = cleanExisting(input.existing);
  const base = { jobTitle: oneLine(input.jobTitle, 120), description, existing };

  const first = parseModelAnswer(await callGemini(buildQuestionRequest(base), options));
  if (first.kind === "insufficient") return { generated: false, reason: "insufficient" };
  const firstProblem = isTooLongToUse(first.question) ? "long" : isTooSimilar(first.question, existing) ? "similar" : null;
  if (!firstProblem) return { generated: true, question: first.question };

  const second = parseModelAnswer(await callGemini(buildQuestionRequest({ ...base, avoid: first.question, avoidReason: firstProblem }), options));
  if (second.kind === "insufficient") return { generated: false, reason: "insufficient" };
  if (isTooLongToUse(second.question)) return { generated: false, reason: "long" };
  if (isTooSimilar(second.question, existing)) return { generated: false, reason: "similar" };
  return { generated: true, question: second.question };
}
