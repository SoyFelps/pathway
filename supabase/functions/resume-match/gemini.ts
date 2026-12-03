// Calls Google Gemini for the resume match. Same pinned models and order as ai-questions (the small Flash-Lite first, the bigger ones as the reserve when
// Google says one is busy or slow). Temperature 0 and a fixed JSON shape, so the same resume gets the same answer as far as the model allows.

export interface ModelChoice { name: string; thinkingLevel: string; timeoutMs: number }
export const MODEL_CHAIN: ModelChoice[] = [
  { name: "gemini-3.5-flash-lite", thinkingLevel: "minimal", timeoutMs: 45_000 },
  { name: "gemini-3.6-flash", thinkingLevel: "minimal", timeoutMs: 55_000 },
  { name: "gemini-3.8-flash", thinkingLevel: "low", timeoutMs: 55_000 },
];
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

/** Tokens of one Gemini answer (numbers only), for the AI credits ledger. Google bills the model's thinking as output. */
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

export async function callGemini(request: { generationConfig: Record<string, unknown> }, options: GeminiOptions): Promise<unknown> {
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
      // Only Google's error code and reason (e.g. INVALID_ARGUMENT / API_KEY_INVALID): never its message, which may quote the request.
      // deno-lint-ignore no-explicit-any
      const problem: any = await response.json().catch(() => null);
      const reasons = (Array.isArray(problem?.error?.details) ? problem.error.details : []).map((item: { reason?: unknown }) => String(item?.reason || "")).filter(Boolean).join(",");
      console.error("resume-match: gemini refused", model.name, response.status, String(problem?.error?.status || ""), reasons);
      if (!RETRY_STATUSES.has(response.status)) break; // a bad request will not get better with another model
    } catch {
      lastStatus = 0; // timeout or network problem: try the next model
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`gemini_http_${lastStatus}`); // only the status: never a body, a key, the resume or the job text
}
