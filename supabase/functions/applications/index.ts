import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { companyLogoUrl } from "./brand-mail.ts";
import { buildConfirmationEmail } from "./email.ts";
import { verifyTurnstileToken } from "./captcha.ts";
import { COUNTRY_NAMES, DIVERSITY, DIVERSITY_KEYS, PRONOUNS, PRONOUN_OTHER, PRONOUN_OTHER_MAX } from "./geo.ts";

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
const BUCKET = "applicant-resumes";
const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const MAX_FORM_BYTES = MAX_RESUME_BYTES + 128 * 1024;
const NOTICE_VERSION = "2026-10-01-v1";
const MIME_EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const EXTENSION_MIMES: Record<string, string> = Object.fromEntries(Object.entries(MIME_EXTENSIONS).map(([mime, ext]) => [ext, mime]));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const envJsonValue = (name: string): string => {
  try {
    const parsed = JSON.parse(Deno.env.get(name) || "{}");
    return String(parsed.default || "");
  } catch {
    return "";
  }
};
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || envJsonValue("SUPABASE_SECRET_KEYS");
const publicKey = envJsonValue("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "sb_publishable_YReNH0qn4Y68VHnCjpqg7g_x9lsdu_I";
// Candidate confirmation e-mail (Resend). Without a verified sending domain Resend only delivers to the account owner's own address.
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const EMAIL_FROM_ADDRESS = Deno.env.get("EMAIL_FROM") || "onboarding@resend.dev";
// Cloudflare Turnstile CAPTCHA: enforced whenever the secret is set (the owner sets it in the Supabase dashboard).
const TURNSTILE_SECRET_KEY = Deno.env.get("TURNSTILE_SECRET_KEY") || "";
if (!TURNSTILE_SECRET_KEY) console.warn("TURNSTILE_SECRET_KEY is not set: the application form is not protected by a CAPTCHA.");
// Safety ceilings per job across all visitors. They are deliberately high (large employers get hundreds of applications a day);
// override them with the FLOW_MAX_APPLICATIONS_PER_HOUR / FLOW_MAX_APPLICATIONS_PER_DAY secrets if a company needs more.
const positiveInt = (name: string, fallback: number): number => {
  const value = Math.floor(Number(Deno.env.get(name)));
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
const FLOW_MAX_PER_HOUR = positiveInt("FLOW_MAX_APPLICATIONS_PER_HOUR", 300);
const FLOW_MAX_PER_DAY = positiveInt("FLOW_MAX_APPLICATIONS_PER_DAY", 2000);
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
  return status === 204
    ? new Response(null, { status, headers })
    : new Response(JSON.stringify(body), { status, headers });
}

function fail(req: Request, status: number, message: string) {
  return response(req, status, { error: message });
}

function cleanName(value: unknown, max = 200): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function isDigitsOnlyAnswer(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return /^[0-9]+$/.test(value);
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function boundedRequest(req: Request, maxBytes: number): Promise<Request | null> {
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new Request(req.url, { method: req.method, headers: req.headers, body: bytes });
}


async function loadActiveFlow(publishedId: string) {
  if (!admin) throw new Error("Application service is not configured.");
  const { data: publication, error: publicationError } = await admin
    .from("published_flows").select("id,flow_id,workspace_id,snapshot").eq("id", publishedId).maybeSingle();
  if (publicationError) throw publicationError;
  if (!publication) throw new Error("This job link is no longer available.");
  const { data: flow, error: flowError } = await admin
    .from("application_flows").select("id,workspace_id,publication_status,active_published_flow_id,interview_language,closes_at")
    .eq("id", publication.flow_id).eq("workspace_id", publication.workspace_id).maybeSingle();
  if (flowError) throw flowError;
  if (!flow || flow.publication_status !== "published" || flow.active_published_flow_id !== publication.id) {
    throw new Error("This job is no longer accepting applications.");
  }
  // The optional closing date (2026-12-18, plano-pagina-carreira.md section 5): from the end of that day on, the job is closed. It stays
  // published (same link), so a new date reopens it. Someone still filling in the form when it closes gets this message on sending.
  if (flow.closes_at && Date.parse(flow.closes_at) <= Date.now()) throw new Error("Applications for this job are closed.");
  // A workspace scheduled for deletion (plano-exclusao-agendada.md) takes no applications; its jobs stay published for a restore.
  const { data: frozen, error: frozenError } = await admin.rpc("workspace_is_frozen", { p_workspace_id: flow.workspace_id });
  if (frozenError) { console.error("Workspace deletion check unavailable:", frozenError.message); throw new Error("This job is no longer accepting applications."); }
  if (frozen === true) throw new Error("This job is no longer accepting applications.");
  // A damaged job (it fails the minimum structure) must not keep collecting candidate data: turn it off right here.
  const { data: intact, error: intactError } = await admin.rpc("application_flow_is_intact", { p_flow_id: flow.id });
  if (intactError) {
    console.error("Job integrity check unavailable:", intactError.message);
  } else if (intact === false) {
    const { error: unpublishError } = await admin.rpc("unpublish_damaged_flow", { p_flow_id: flow.id });
    if (unpublishError) console.error("Damaged job could not be unpublished:", unpublishError.message);
    throw new Error("This job is no longer accepting applications.");
  }
  const { data: subscription, error: subscriptionError } = await admin.from("workspace_subscriptions")
    .select("status,current_period_end").eq("workspace_id", flow.workspace_id).maybeSingle();
  if (subscriptionError) throw subscriptionError;
  if (subscription?.status !== "active" || !subscription.current_period_end || Date.parse(subscription.current_period_end) <= Date.now()) {
    throw new Error("This job is no longer accepting applications.");
  }
  return { publication, flow, snapshot: publication.snapshot as Record<string, unknown> };
}

function parseJsonField<T>(form: FormData, key: string, fallback: T): T {
  const value = form.get(key);
  if (typeof value !== "string") return fallback;
  try { return JSON.parse(value) as T; }
  catch { throw new Error(`The application field '${key}' is invalid.`); }
}

async function validateApplicantSubmission(snapshot: Record<string, unknown>, input: {
  name: unknown;
  email: unknown;
  candidateInfo: unknown;
  diversity: unknown;
  answers: unknown;
  privacyAcknowledged: unknown;
  resume: File | null;
}) {
  const name = cleanName(input.name, 200);
  const email = cleanName(input.email, 254).toLowerCase();
  if (!name) throw new Error("Enter your full name.");
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (input.privacyAcknowledged !== "true") throw new Error("Confirm the privacy notice to continue.");

  const resume = input.resume;
  if (!(resume instanceof File) || resume.size < 1) throw new Error("Choose a resume before submitting your application.");
  if (resume.size > MAX_RESUME_BYTES) throw new Error("Your resume must be 10 MB or smaller.");
  const filename = cleanName(resume.name, 255).replace(/[\\/]/g, "_");
  const extension = filename.split(".").pop()?.toLowerCase() || "";
  const reportedType = resume.type.toLowerCase();
  const contentType = (!reportedType || reportedType === "application/octet-stream")
    ? EXTENSION_MIMES[extension]
    : reportedType;
  if (!MIME_EXTENSIONS[contentType] || extension !== MIME_EXTENSIONS[contentType]) throw new Error("Upload your resume as a PDF, DOC, or DOCX file.");
  const signature = new Uint8Array(await resume.slice(0, 1024).arrayBuffer());
  const startsWith = (bytes: number[]) => bytes.every((byte, index) => signature[index] === byte);
  const pdfSignature = Array.from(signature).some((_, index) => index <= signature.length - 5 &&
    signature[index] === 0x25 && signature[index + 1] === 0x50 && signature[index + 2] === 0x44 && signature[index + 3] === 0x46 && signature[index + 4] === 0x2d);
  const looksLikeExpectedFile = contentType === "application/pdf" ? pdfSignature
    : contentType === "application/msword" ? startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    : startsWith([0x50, 0x4b, 0x03, 0x04]) || startsWith([0x50, 0x4b, 0x05, 0x06]);
  if (!looksLikeExpectedFile) throw new Error("The selected file does not look like a valid PDF, DOC, or DOCX resume.");

  const nodes = Array.isArray(snapshot.nodes) ? snapshot.nodes as Array<Record<string, unknown>> : [];
  const edges = Array.isArray(snapshot.edges) ? snapshot.edges as Array<Record<string, unknown>> : [];
  const info = nodes.filter((node) => node.type === "candidateInfo");
  if (nodes.length < 2 || info.length !== 1 || nodes.length > 200 || edges.length > 400) throw new Error("This published job flow is invalid.");
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  const startEdges = edges.filter((edge) => edge.fromNodeId === info[0].id);
  if (startEdges.length !== 1) throw new Error("This published job flow is invalid.");
  let current = byId.get(String(startEdges[0].toNodeId));
  const submitted = Array.isArray(input.answers) ? input.answers as Array<Record<string, unknown>> : null;
  if (!submitted || submitted.length > 100) throw new Error("Some answers could not be validated.");
  let answerIndex = 0;
  let steps = 0;
  // The employer's private screening rules (auto-fail). They are read from the stored snapshot here, on the server; the public copy of the job never contains them.
  const autoFailReasons: string[] = [];

  while (current && current.type !== "end") {
    if (++steps > 100) throw new Error("This published job flow is invalid.");
    const nodeId = String(current.id);
    const type = String(current.type);
    if (!["shortText", "singleChoice", "multiChoice"].includes(type)) throw new Error("This published job flow contains an unsupported question.");
    const responseItem = submitted[answerIndex++];
    if (!responseItem || responseItem.nodeId !== nodeId) throw new Error("Please complete each question before submitting.");
    const options = Array.isArray(current.options) ? current.options.map(String) : [];
    const answer = responseItem.answer;
    if (type === "shortText") {
      if (typeof answer !== "string" || !answer.trim() || answer.length > 4000) throw new Error("A written answer is missing or too long.");
      if (current.numericOnly === true && !isDigitsOnlyAnswer(answer)) throw new Error("Use digits only (0-9).");
    } else if (type === "singleChoice") {
      if (typeof answer !== "string" || !options.includes(answer)) throw new Error("Choose one of the listed options.");
    } else if (!Array.isArray(answer) || answer.length < 1 || answer.length > options.length || answer.some((item) => typeof item !== "string" || !options.includes(item)) || new Set(answer).size !== answer.length) {
      throw new Error("Choose at least one valid option.");
    }
    const questionLabel = cleanName(current.label, 120);
    const failOptions = Array.isArray(current.autoFailOptions) ? current.autoFailOptions.map(String) : [];
    if (type === "singleChoice" && failOptions.includes(String(answer))) {
      autoFailReasons.push(`Answered "${cleanName(answer, 80)}" to "${questionLabel}"`);
    } else if (type === "multiChoice") {
      const hits = (answer as string[]).filter((item) => failOptions.includes(item));
      if (hits.length) autoFailReasons.push(`Selected ${hits.map((item) => `"${cleanName(item, 80)}"`).join(", ")} for "${questionLabel}"`);
    } else if (type === "shortText" && current.numericOnly === true && Number.isInteger(current.autoFailBelow) && Number((answer as string).trim()) < (current.autoFailBelow as number)) {
      autoFailReasons.push(`Answered ${(answer as string).trim().slice(0, 12)} to "${questionLabel}" (minimum ${current.autoFailBelow})`);
    } else if (type === "shortText" && current.numericOnly === true && Number.isInteger(current.autoFailAbove) && Number((answer as string).trim()) > (current.autoFailAbove as number)) {
      autoFailReasons.push(`Answered ${(answer as string).trim().slice(0, 12)} to "${questionLabel}" (maximum ${current.autoFailAbove})`);
    }
    const outgoing = edges.filter((edge) => edge.fromNodeId === nodeId);
    const chosenEdge = type === "singleChoice"
      ? outgoing.find((edge) => edge.optionValue === answer)
      : outgoing.find((edge) => !edge.optionValue) || (outgoing.length === 1 ? outgoing[0] : null);
    if (!chosenEdge) throw new Error("The selected answer has no valid next step.");
    current = byId.get(String(chosenEdge.toNodeId));
  }
  if (!current || current.type !== "end" || answerIndex !== submitted.length) throw new Error("The application answers do not match this job flow.");

  const configured = snapshot.candidateInfoFields && typeof snapshot.candidateInfoFields === "object"
    ? snapshot.candidateInfoFields as Record<string, unknown> : {};
  // Details the employer may ask for (address, work authorization and the separate current-country list are no longer offered, so they are never stored).
  const allowedOptional = new Set(["phone", "country", "city", "linkedin", "portfolio", "pronouns", "cpf", "ssn", "passport"]);
  const countries = new Set(COUNTRY_NAMES);
  const rawInfo = input.candidateInfo && typeof input.candidateInfo === "object" && !Array.isArray(input.candidateInfo)
    ? input.candidateInfo as Record<string, unknown> : {};
  const detailNames: Record<string, string> = {
    phone: "phone number", country: "country of birth", city: "current location", linkedin: "LinkedIn profile", portfolio: "portfolio website", pronouns: "pronouns", cpf: "CPF", ssn: "Social Security number", passport: "passport number",
  };
  const candidateInfo: Record<string, string> = {};
  // Every detail the employer asked for is required (lists offer "Prefer not to say" where a person may not want to answer).
  for (const key of allowedOptional) {
    if (configured[key] !== true) continue;
    const text = cleanName(rawInfo[key], key === "linkedin" || key === "portfolio" ? 500 : 150);
    if (!text) throw new Error(`Enter your ${detailNames[key]}.`);
    if (key === "country" && !countries.has(text)) throw new Error("Choose your country of birth from the list.");
    // A phone number starts with its country code (+55 31 99999 9999): 7 to 15 digits, nothing but digits, spaces, dashes and parentheses.
    if (key === "phone" && (!/^\+[0-9 ()-]+$/.test(text) || text.replace(/[^0-9]/g, "").length < 7 || text.replace(/[^0-9]/g, "").length > 15)) {
      throw new Error("Enter a valid phone number, with its country code.");
    }
    if (key === "pronouns" && !PRONOUNS.includes(text) && text !== PRONOUN_OTHER
        && !(text.startsWith(`${PRONOUN_OTHER}: `) && text.length > PRONOUN_OTHER.length + 2 && text.length <= PRONOUN_OTHER.length + 2 + PRONOUN_OTHER_MAX)) {
      throw new Error("Choose your pronouns from the list.");
    }
    if (key === "linkedin" || key === "portfolio") {
      try {
        const parsed = new URL(text);
        if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
      } catch { throw new Error(`Enter a valid ${key === "linkedin" ? "LinkedIn" : "portfolio"} URL.`); }
    }
    if (key === "cpf" || key === "ssn" || key === "passport") {
      const normalized = normalizeIdDocument(key, text);
      if (!normalized) throw new Error(key === "cpf" ? "Enter a valid CPF." : key === "ssn" ? "Enter a valid Social Security number." : "Enter a valid passport number.");
      candidateInfo[key] = normalized;
      continue;
    }
    candidateInfo[key] = text;
  }

  // Voluntary self-identification (the second page). Sensitive: it is kept in its own table, apart from candidate_info.
  let diversity: Record<string, string> | null = null;
  if (configured.diversity === true) {
    const rawDiversity = input.diversity && typeof input.diversity === "object" && !Array.isArray(input.diversity)
      ? input.diversity as Record<string, unknown> : {};
    const answers: Record<string, string> = {};
    for (const key of DIVERSITY_KEYS) {
      const value = cleanName(rawDiversity[key], 120);
      if (key === "disabilityType" && answers.disability !== "Yes") { answers[key] = ""; continue; }
      if (!DIVERSITY[key].includes(value)) throw new Error("Answer the voluntary questions on the second page (you can choose “Prefer not to say”).");
      answers[key] = value;
    }
    diversity = answers;
  }

  const storedAnswers = submitted.map((item, index) => ({
    nodeId: String(item.nodeId), question: cleanName(byId.get(String(item.nodeId))?.label, 500), answer: item.answer, order: index + 1,
  }));
  if (current.subtype === "disqualified") autoFailReasons.push('Reached the "Not a match this time" result');
  return {
    name, email, candidateInfo, diversity, answers: storedAnswers,
    outcomeStatus: autoFailReasons.length ? "failed" : "new",
    autoFailReason: autoFailReasons.length ? autoFailReasons.join("; ").slice(0, 600) : null,
    filename, contentType, resume,
  };
}

// CPF, SSN and passport (same rules as normalizeIdDocument in pathway.js; a test keeps them identical): the cleaned value, or "" when invalid.
function normalizeIdDocument(key: string, raw: string): string {
  const text = String(raw ?? "").trim();
  const digits = text.replace(/[^0-9]/g, "");
  if (key === "cpf") {
    if (!/^[0-9.\-\s]+$/.test(text) || digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return "";
    const check = (length: number) => { let sum = 0; for (let i = 0; i < length; i += 1) sum += Number(digits[i]) * (length + 1 - i); const rest = (sum * 10) % 11; return rest === 10 ? 0 : rest; };
    if (check(9) !== Number(digits[9]) || check(10) !== Number(digits[10])) return "";
    return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  }
  if (key === "ssn") {
    if (!/^[0-9\-\s]+$/.test(text) || digits.length !== 9) return "";
    const area = Number(digits.slice(0, 3));
    if (area === 0 || area === 666 || area >= 900 || digits.slice(3, 5) === "00" || digits.slice(5) === "0000") return "";
    return digits.replace(/^(\d{3})(\d{2})(\d{4})$/, "$1-$2-$3");
  }
  if (key === "passport") {
    const clean = text.replace(/[\s-]/g, "").toUpperCase();
    return /^[A-Z0-9]{6,9}$/.test(clean) ? clean : "";
  }
  return "";
}

// Best effort: a failed confirmation e-mail must never fail or undo an application that is already saved.
// language: the job's language (application_flows.interview_language: 'en', 'pt', 'es' or null = English), like the job page.
async function sendApplicationConfirmation(applicantId: string, to: string, name: string, snapshot: Record<string, unknown>, language: unknown) {
  if (!RESEND_API_KEY) {
    console.log("Confirmation e-mail skipped: RESEND_API_KEY is not configured.");
    return;
  }
  try {
    const profile = snapshot.companyProfile && typeof snapshot.companyProfile === "object" ? snapshot.companyProfile as Record<string, unknown> : {};
    // The company's logo and colour (read from the database: the job snapshot keeps only the name and the logo path).
    let brandLogoUrl: string | null = null;
    let brandColor: string | null = null;
    if (typeof profile.id === "string" && UUID_RE.test(profile.id)) {
      const { data: company } = await admin!.from("workspace_companies").select("logo_path,primary_color").eq("id", profile.id).maybeSingle();
      brandLogoUrl = companyLogoUrl(projectUrl, company?.logo_path);
      brandColor = company?.primary_color || null;
    }
    const content = buildConfirmationEmail({ name, jobTitle: snapshot.jobTitle, companyName: profile.name || snapshot.companyName, language, brandLogoUrl, brandColor });
    const from = EMAIL_FROM_ADDRESS.includes("<") ? EMAIL_FROM_ADDRESS : `${content.fromName} <${EMAIL_FROM_ADDRESS}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `application-confirmation/${applicantId}`,
      },
      body: JSON.stringify({ from, to: [to], subject: content.subject, text: content.text, html: content.html }),
      signal: AbortSignal.timeout(8000),
    });
    if (result.ok) {
      console.log("Confirmation e-mail accepted by Resend.");
    } else {
      const detail = await result.json().catch(() => ({})) as { name?: string; message?: string };
      console.error(`Confirmation e-mail rejected (HTTP ${result.status}): ${cleanName(detail.name, 60)} ${cleanName(detail.message, 160)}`);
    }
  } catch (error) {
    console.error("Confirmation e-mail failed:", error instanceof Error ? error.name : "unknown error");
  }
}

async function submitApplicant(req: Request, form: FormData) {
  if (!admin) return fail(req, 500, "Application service is not configured.");
  const publishedId = cleanName(form.get("publishedFlowId"), 100);
  const submissionKey = cleanName(form.get("submissionKey"), 100);
  if (!UUID_RE.test(publishedId) || !UUID_RE.test(submissionKey)) return fail(req, 400, "This application link is invalid.");
  if (cleanName(form.get("website"), 300)) return response(req, 200, { submitted: true, accepted: true });

  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  // CAPTCHA first: it is the cheapest way to turn bots away, before any database or storage work.
  if (TURNSTILE_SECRET_KEY) {
    const captcha = await verifyTurnstileToken(TURNSTILE_SECRET_KEY, form.get("turnstileToken"), ip);
    if (!captcha.ok) {
      if (captcha.reason === "unavailable") {
        console.error(`Security check unavailable: ${captcha.codes.join(",")}`);
        return fail(req, 503, "The security check is temporarily unavailable. Please try again in a moment.");
      }
      return fail(req, 400, captcha.reason === "missing"
        ? "Complete the security check to submit your application."
        : "The security check failed. Please try again.");
    }
  }

  let active;
  let normalized;
  try {
    active = await loadActiveFlow(publishedId);
    normalized = await validateApplicantSubmission(active.snapshot, {
      name: form.get("name"), email: form.get("email"), candidateInfo: parseJsonField(form, "candidateInfo", {}), diversity: parseJsonField(form, "diversity", null),
      answers: parseJsonField(form, "answers", []), privacyAcknowledged: form.get("privacyAcknowledged"),
      resume: form.get("resume") instanceof File ? form.get("resume") as File : null,
    });
  } catch (error) {
    return fail(req, 400, error instanceof Error ? error.message : "The application could not be validated.");
  }

  const userAgent = cleanName(req.headers.get("user-agent"), 200);
  const clientKeyHash = await sha256Hex(`${active.flow.id}|${ip}|${ip === "unknown" ? userAgent : ""}`);
  const { data: underLimit, error: limitError } = await admin.rpc("consume_applicant_submission_limit", { p_flow_id: active.flow.id, p_client_key_hash: clientKeyHash });
  if (limitError) return fail(req, 503, "Applications are temporarily unavailable. Please try again shortly.");
  if (!underLimit) return fail(req, 429, "Too many application attempts. Please wait before trying again.");

  const { data: existing, error: existingError } = await admin.from("applicants").select("id").eq("flow_id", active.flow.id).eq("submission_key", submissionKey).maybeSingle();
  if (existingError) return fail(req, 503, "Your application could not be checked. Please try again.");
  if (existing) return response(req, 200, { submitted: true, accepted: true });

  // Per-job ceilings across all visitors (high on purpose). They come after the duplicate check so that
  // retrying an application that was already saved still succeeds, and they only count saved applications.
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [lastHour, lastDay] = await Promise.all([
    admin.from("applicants").select("id", { count: "exact", head: true }).eq("flow_id", active.flow.id).gte("submitted_at", hourAgo),
    admin.from("applicants").select("id", { count: "exact", head: true }).eq("flow_id", active.flow.id).gte("submitted_at", dayAgo),
  ]);
  if (lastHour.error || lastDay.error) return fail(req, 503, "Your application could not be checked. Please try again.");
  if ((lastHour.count ?? 0) >= FLOW_MAX_PER_HOUR || (lastDay.count ?? 0) >= FLOW_MAX_PER_DAY) {
    console.error(`Application ceiling reached for flow ${active.flow.id}: ${lastHour.count ?? 0} in the last hour, ${lastDay.count ?? 0} in the last 24 hours.`);
    return fail(req, 429, "This job is receiving a very high volume of applications right now. Please try again in a little while.");
  }

  // Candidates may apply to the same job more than once; the hiring team sees a single card with every application on it.
  // The latest earlier application tells us two things: whether this is the first one (only the first gets a confirmation
  // e-mail) and which stage the candidate is in. A repeat application inherits that stage, Failed included, so it never
  // jumps back to New or out of a rejection. The visitor is never told any of this, so the form cannot be used to find
  // out who applied where.
  const { data: previousApplications, error: previousError } = await admin.from("applicants")
    .select("status").eq("flow_id", active.flow.id).eq("candidate_email", normalized.email)
    .order("submitted_at", { ascending: false }).limit(1);
  // Owner, 2026-12-20: the same CPF, SSN or passport (same type, already cleaned by normalizeIdDocument) on the same job is the same
  // candidate, even with another e-mail. The application then joins that card: it is stored under the card's e-mail (the address the
  // team, the interviews and the tests already use) and the address typed this time is kept as candidate_info.appliedEmail, shown in its
  // tab. Only new applications are merged; nothing is told to the visitor.
  let candidateEmail = normalized.email;
  let documentMatch: { status?: string } | null = null;
  if (!previousError && (previousApplications?.length ?? 0) === 0) {
    for (const key of ["cpf", "ssn", "passport"]) {
      const value = normalized.candidateInfo[key];
      if (typeof value !== "string" || !value) continue;
      const { data: sameDocument, error: documentError } = await admin.from("applicants")
        .select("status, candidate_email").eq("flow_id", active.flow.id).eq(`candidate_info->>${key}`, value)
        .order("submitted_at", { ascending: false }).limit(1);
      const earlier = documentError ? null : sameDocument?.[0];
      if (earlier && typeof earlier.candidate_email === "string" && earlier.candidate_email && earlier.candidate_email !== normalized.email) {
        candidateEmail = earlier.candidate_email;
        normalized.candidateInfo.appliedEmail = normalized.email;
        documentMatch = earlier;
        break;
      }
    }
  }
  const firstForAddress = !previousError && (previousApplications?.length ?? 0) === 0 && !documentMatch;
  const inheritedStatus = previousApplications?.[0]?.status ?? documentMatch?.status;
  const initialStatus = typeof inheritedStatus === "string" && inheritedStatus ? inheritedStatus : normalized.outcomeStatus;

  const resumePath = `${active.flow.workspace_id}/${active.flow.id}/${submissionKey}.${MIME_EXTENSIONS[normalized.contentType]}`;
  const file = normalized.resume;
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(resumePath, file, {
    contentType: normalized.contentType, cacheControl: "3600", upsert: false,
  });
  if (uploadError) return fail(req, 503, "Your resume could not be securely uploaded. Please try again.");

  const { error: insertError } = await admin.from("applicants").insert({
    id: submissionKey, submission_key: submissionKey,
    workspace_id: active.flow.workspace_id, flow_id: active.flow.id, published_flow_id: active.publication.id,
    candidate_name: normalized.name, candidate_email: candidateEmail, candidate_info: normalized.candidateInfo,
    responses: normalized.answers, resume_path: resumePath, resume_filename: normalized.filename,
    resume_content_type: normalized.contentType, status: initialStatus,
    // Why the system moved a new candidate to Failed by the system, for the hiring team (a repeat application inherits the stage and keeps no reason of its own).
    auto_fail_reason: inheritedStatus ? null : normalized.autoFailReason,
    privacy_notice_version: NOTICE_VERSION, privacy_acknowledged_at: new Date().toISOString(),
  });
  if (insertError) {
    await admin.storage.from(BUCKET).remove([resumePath]);
    if (insertError.code === "23505") return response(req, 200, { submitted: true, accepted: true });
    return fail(req, 503, "Your application could not be saved. Please try again.");
  }
  // The voluntary self-identification answers go to their own table (not readable by the hiring team), tied to this application.
  if (normalized.diversity) {
    const answers = normalized.diversity;
    const { error: diversityError } = await admin.from("applicant_diversity").insert({
      applicant_id: submissionKey, workspace_id: active.flow.workspace_id, flow_id: active.flow.id,
      gender_identity: answers.genderIdentity, transgender: answers.transgender, sexual_orientation: answers.sexualOrientation, race_ethnicity: answers.raceEthnicity,
      disability: answers.disability, disability_type: answers.disabilityType || null,
    });
    if (diversityError) console.error("Diversity answers could not be saved:", diversityError.message);
  }
  // Only a newly saved, validated application reaches this point: honeypot hits, invalid forms and duplicate submissions return earlier.
  if (firstForAddress) {
    const confirmation = sendApplicationConfirmation(submissionKey, normalized.email, normalized.name, active.snapshot, active.flow.interview_language);
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } }).EdgeRuntime;
    if (runtime?.waitUntil) runtime.waitUntil(confirmation); else await confirmation;
  } else {
    console.log("Confirmation e-mail skipped: this address has already applied to this job.");
  }
  return response(req, 200, { submitted: true, accepted: true });
}

// The workspace an Applicants request is about. A person can own or belong to several: use the one the app names, else the one that holds the flow,
// else the last one used, the oldest owned one, the oldest membership. Owners always pass; members need Applicants access and an active plan.
async function resolveApplicantsWorkspace(req: Request, userId: string, requestedId: unknown, flowId: string, planMessage: string): Promise<{ workspaceId: string } | Response> {
  if (!admin) return fail(req, 500, "Application service is not configured.");
  let workspaceId = String(requestedId || "");
  if (workspaceId && !UUID_RE.test(workspaceId)) return fail(req, 400, "Choose a valid workspace.");
  if (!workspaceId && flowId) {
    const { data: flow, error } = await admin.from("application_flows").select("workspace_id").eq("id", flowId).maybeSingle();
    if (error) return fail(req, 503, "The job flow could not be checked.");
    workspaceId = String(flow?.workspace_id || "");
  }
  const [{ data: owned, error: ownerError }, { data: memberships, error: memberError }, { data: profile, error: profileError }] = await Promise.all([
    admin.from("workspaces").select("id").eq("owner_id", userId).order("created_at").order("id"),
    admin.from("workspace_members").select("workspace_id,can_applicants").eq("user_id", userId).order("created_at").order("id"),
    admin.from("profiles").select("last_workspace_id").eq("user_id", userId).maybeSingle(),
  ]);
  if (ownerError || memberError || profileError) return fail(req, 503, "Your workspace access could not be checked.");
  const ownedList = owned || [];
  const memberList = memberships || [];
  if (!workspaceId) {
    const last = String(profile?.last_workspace_id || "");
    workspaceId = ownedList.find((row) => row.id === last)?.id || memberList.find((row) => row.workspace_id === last)?.workspace_id
      || ownedList[0]?.id || memberList[0]?.workspace_id || "";
  }
  if (ownedList.some((row) => row.id === workspaceId)) return { workspaceId };
  const membership = memberList.find((row) => row.workspace_id === workspaceId);
  if (!membership?.can_applicants || !workspaceId) return fail(req, 403, "You do not have Applicants access to a workspace.");
  const { data: plan, error: planError } = await admin.from("workspace_subscriptions").select("status,current_period_end").eq("workspace_id", workspaceId).maybeSingle();
  if (planError) return fail(req, 503, "Your workspace access could not be checked.");
  if (plan?.status !== "active" || Date.parse(plan.current_period_end || "") <= Date.now()) return fail(req, 403, planMessage);
  return { workspaceId };
}

async function deleteFlowForOwner(req: Request, body: Record<string, unknown>) {
  if (!admin) return fail(req, 500, "Application service is not configured.");
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!bearer) return fail(req, 401, "Sign in to delete this job flow.");
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");
  const flowId = String(body.flowId || "");
  if (!UUID_RE.test(flowId)) return fail(req, 400, "This job flow is invalid.");
  const { data: flow, error: flowError } = await admin.from("application_flows").select("id,workspace_id").eq("id", flowId).maybeSingle();
  if (flowError) return fail(req, 503, "The job flow could not be checked.");
  let workspaceId = flow?.workspace_id as string | undefined;
  if (workspaceId) {
    const { data: workspace, error: workspaceError } = await admin.from("workspaces").select("id,owner_id").eq("id", workspaceId).maybeSingle();
    if (workspaceError || !workspace) return fail(req, 403, "You do not have access to this job flow.");
    if (workspace.owner_id !== auth.user.id) {
      const [{ data: membership, error: membershipError }, { data: subscription, error: subscriptionError }] = await Promise.all([
        admin.from("workspace_members").select("can_flows").eq("workspace_id", workspaceId).eq("user_id", auth.user.id).maybeSingle(),
        admin.from("workspace_subscriptions").select("status,current_period_end").eq("workspace_id", workspaceId).maybeSingle(),
      ]);
      const active = subscription?.status === "active" && Date.parse(subscription.current_period_end || "") > Date.now();
      if (membershipError || subscriptionError || !membership?.can_flows || !active) return fail(req, 403, "You do not have active Flow access to this workspace.");
    }
  } else {
    let ownedQuery = admin.from("workspaces").select("id").eq("owner_id", auth.user.id);
    if (UUID_RE.test(String(body.workspaceId || ""))) ownedQuery = ownedQuery.eq("id", String(body.workspaceId));
    const { data: workspaces, error: workspaceError } = await ownedQuery.order("created_at").order("id").limit(1);
    if (workspaceError || !workspaces?.length) return fail(req, 403, "You do not have access to this workspace.");
    workspaceId = workspaces[0].id;
  }

  if (flow) {
    const { error: pauseError } = await admin.from("application_flows")
      .update({ publication_status: "draft", active_published_flow_id: null })
      .eq("id", flowId).eq("workspace_id", workspaceId);
    if (pauseError) return fail(req, 503, "New applications could not be paused.");
  }
  const folder = `${workspaceId}/${flowId}`;
  const paths: string[] = [];
  for (let offset = 0; offset < 10000; offset += 100) {
    const { data: files, error: listError } = await admin.storage.from(BUCKET).list(folder, { limit: 100, offset });
    if (listError) return fail(req, 503, "The flow's resume files could not be listed; no data was deleted.");
    paths.push(...(files || []).filter((file) => file.id).map((file) => `${folder}/${file.name}`));
    if (!files || files.length < 100) break;
  }

  for (let index = 0; index < paths.length; index += 100) {
    const { error } = await admin.storage.from(BUCKET).remove(paths.slice(index, index + 100));
    if (error) return fail(req, 503, "Private resume cleanup failed; applicant records were kept. The job was paused. Retry delete to finish cleanup.");
  }
  if (flow) {
    const { error: deleteError } = await admin.from("application_flows").delete().eq("id", flowId).eq("workspace_id", workspaceId);
    if (deleteError) return fail(req, 503, `Resume files were removed, but the flow record could not be deleted: ${deleteError.message}`);
  }
  return response(req, 200, { deleted: true, resumesRemoved: true, remainingResumeCount: 0 });
}

async function deleteFailedApplicants(req: Request, body: Record<string, unknown>) {
  if (!admin) return fail(req, 500, "Application service is not configured.");
  const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!bearer) return fail(req, 401, "Sign in to manage applicants.");
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");
  const flowId = String(body.flowId || "");
  if (flowId && !UUID_RE.test(flowId)) return fail(req, 400, "This job flow is invalid.");

  const resolved = await resolveApplicantsWorkspace(req, auth.user.id, body.workspaceId, flowId, "An active plan is required to manage shared applicants.");
  if (resolved instanceof Response) return resolved;
  const workspaceId = resolved.workspaceId;

  let deleted = 0;
  for (let batch = 0; batch < 100; batch++) {
    let query = admin.from("applicants").select("id,resume_path,flow_id,candidate_email").eq("workspace_id", workspaceId).eq("status", "failed").limit(100);
    if (flowId) query = query.eq("flow_id", flowId);
    const { data: rows, error: listError } = await query;
    if (listError) return fail(req, 503, "The failed applicants could not be listed; nothing more was deleted.");
    if (!rows?.length) break;
    const paths = rows.map((row) => String(row.resume_path || "")).filter((path) => path.startsWith(`${workspaceId}/`));
    if (paths.length) {
      const { error: removeError } = await admin.storage.from(BUCKET).remove(paths);
      if (removeError) return fail(req, 503, "Resume cleanup failed; the remaining failed applicants were kept. Try again.");
    }
    let deleteQuery = admin.from("applicants").delete().eq("workspace_id", workspaceId).eq("status", "failed").in("id", rows.map((row) => row.id));
    if (flowId) deleteQuery = deleteQuery.eq("flow_id", flowId);
    const { error: deleteError } = await deleteQuery;
    if (deleteError) return fail(req, 503, "Resumes were removed, but some applicant records could not be deleted. Try again.");
    deleted += rows.length;
    // The team's comments about these candidates go too, unless the candidate still has another application in that job.
    const emailsByFlow = new Map<string, Set<string>>();
    for (const row of rows) {
      const flowKey = String(row.flow_id);
      if (!emailsByFlow.has(flowKey)) emailsByFlow.set(flowKey, new Set());
      emailsByFlow.get(flowKey)!.add(String(row.candidate_email));
    }
    for (const [candidateFlowId, emailSet] of emailsByFlow) {
      const emails = [...emailSet];
      const { data: remaining, error: remainingError } = await admin.from("applicants").select("candidate_email")
        .eq("workspace_id", workspaceId).eq("flow_id", candidateFlowId).in("candidate_email", emails);
      if (remainingError) return fail(req, 503, "Candidates were deleted, but their team comments could not be checked. Try again.");
      const stillThere = new Set((remaining || []).map((row) => String(row.candidate_email)));
      const goneEmails = emails.filter((email) => !stillThere.has(email));
      if (goneEmails.length) {
        const { error: commentError } = await admin.from("applicant_comments").delete()
          .eq("workspace_id", workspaceId).eq("flow_id", candidateFlowId).in("candidate_email", goneEmails);
        if (commentError) return fail(req, 503, "Candidates were deleted, but some team comments could not be removed. Try again.");
      }
    }
    if (rows.length < 100) break;
  }
  return response(req, 200, { deleted, resumesRemoved: true });
}

// Deletes ONE candidate (every application of that e-mail to that job): applicant rows, resume files and the team's comments about them.
// Same access rule as "Clear all failed": the workspace owner, or a member with the Applicants permission while the plan is active.
async function deleteCandidate(req: Request, body: Record<string, unknown>) {
  if (!admin) return fail(req, 500, "Application service is not configured.");
  const bearer = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1] || "";
  if (!bearer) return fail(req, 401, "Sign in to manage candidates.");
  const { data: auth, error: authError } = await admin.auth.getUser(bearer);
  if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");
  const flowId = String(body.flowId || "");
  const email = cleanName(body.email, 254).toLowerCase();
  if (!UUID_RE.test(flowId) || email.length < 3) return fail(req, 400, "This candidate is invalid.");

  const { data: flow, error: flowError } = await admin.from("application_flows").select("id,workspace_id").eq("id", flowId).maybeSingle();
  if (flowError) return fail(req, 503, "The job could not be checked.");
  if (!flow) return fail(req, 404, "This candidate could not be found.");
  const workspaceId = flow.workspace_id as string;
  const { data: workspace, error: workspaceError } = await admin.from("workspaces").select("id,owner_id").eq("id", workspaceId).maybeSingle();
  if (workspaceError || !workspace) return fail(req, 403, "You do not have access to this candidate.");
  if (workspace.owner_id !== auth.user.id) {
    const [{ data: membership, error: memberError }, { data: plan, error: planError }] = await Promise.all([
      admin.from("workspace_members").select("can_applicants").eq("workspace_id", workspaceId).eq("user_id", auth.user.id).maybeSingle(),
      admin.from("workspace_subscriptions").select("status,current_period_end").eq("workspace_id", workspaceId).maybeSingle(),
    ]);
    const active = plan?.status === "active" && Date.parse(plan.current_period_end || "") > Date.now();
    if (memberError || planError || !membership?.can_applicants || !active) return fail(req, 403, "You do not have Applicants access to this workspace.");
  }

  const { data: rows, error: listError } = await admin.from("applicants").select("id,resume_path")
    .eq("workspace_id", workspaceId).eq("flow_id", flowId).eq("candidate_email", email).limit(500);
  if (listError) return fail(req, 503, "The candidate could not be listed; nothing was deleted.");
  const { count: commentCount, error: countError } = await admin.from("applicant_comments").select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId).eq("flow_id", flowId).eq("candidate_email", email);
  if (countError) return fail(req, 503, "The candidate could not be checked; nothing was deleted.");
  if (!rows?.length && !commentCount) return fail(req, 404, "This candidate could not be found.");

  // Files first: if they cannot be removed nothing else is deleted, so the candidate stays complete and the action can be retried.
  const paths = (rows || []).map((row) => String(row.resume_path || "")).filter((path) => path.startsWith(`${workspaceId}/`));
  for (let index = 0; index < paths.length; index += 100) {
    const { error: removeError } = await admin.storage.from(BUCKET).remove(paths.slice(index, index + 100));
    if (removeError) return fail(req, 503, "The resume file could not be removed; nothing was deleted. Try again.");
  }
  if (rows?.length) {
    const { error: deleteError } = await admin.from("applicants").delete().eq("workspace_id", workspaceId).in("id", rows.map((row) => row.id));
    if (deleteError) return fail(req, 503, "The resume was removed, but the candidate record could not be deleted. Try again.");
  }
  const { error: commentError } = await admin.from("applicant_comments").delete().eq("workspace_id", workspaceId).eq("flow_id", flowId).eq("candidate_email", email);
  if (commentError) return fail(req, 503, "The candidate was deleted, but the team comments could not be removed. Try again.");
  return response(req, 200, { deleted: rows?.length ?? 0, commentsDeleted: commentCount ?? 0, resumesRemoved: true });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return response(req, 204, {});
  if (req.method !== "POST") return fail(req, 405, "Use POST for this endpoint.");
  if (origin && !APP_ORIGINS.has(origin)) return fail(req, 403, "This application origin is not allowed.");
  if (!admin || !publicKey) return fail(req, 500, "Application service is not configured.");
  const suppliedKey = req.headers.get("apikey") || req.headers.get("x-api-key") || "";
  if (suppliedKey !== publicKey) return fail(req, 401, "Invalid application client.");
  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > MAX_FORM_BYTES) return fail(req, 413, "The application and resume are too large.");
  const bounded = await boundedRequest(req, MAX_FORM_BYTES);
  if (!bounded) return fail(req, 413, "The application and resume are too large.");

  if (bounded.headers.get("content-type")?.toLowerCase().includes("multipart/form-data")) {
    try {
      const form = await bounded.formData();
      return await submitApplicant(req, form);
    } catch (error) {
      return fail(req, 400, error instanceof Error ? error.message : "The application request is invalid.");
    }
  }

  let body: Record<string, unknown>;
  try {
    const text = await bounded.text();
    if (text.length > 100_000) return fail(req, 413, "The application request is too large.");
    body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return fail(req, 400, "The application request is invalid.");
  }
  // Anonymous page counters (view / start of the form / a step reached). No IP, no cookie, no person is stored; always answers ok.
  // A "step" is the first page ("details") or one question of the published form, with the step the visit came from;
  // the database refuses anything that is not a real connection of the published form.
  if (body.action === "trackEvent") {
    const publishedId = cleanName(body.publishedFlowId, 100);
    const event = String(body.event ?? "");
    if (UUID_RE.test(publishedId) && (event === "view" || event === "start")) {
      const { error } = await admin.rpc("record_job_event", { p_published_flow_id: publishedId, p_event: event });
      if (error) console.error("Job event could not be counted:", error.message);
    } else if (UUID_RE.test(publishedId) && event === "step") {
      const nodeId = cleanName(body.nodeId, 80);
      const fromNodeId = cleanName(body.fromNodeId, 80);
      if (nodeId) {
        const { error } = await admin.rpc("record_job_step", { p_published_flow_id: publishedId, p_node_id: nodeId, p_from_node_id: fromNodeId || null });
        if (error) console.error("Job step could not be counted:", error.message);
      }
    }
    return response(req, 200, { ok: true });
  }
  if (body.action === "listApplicantFlowLabels") {
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] || "";
    if (!bearer) return fail(req, 401, "Sign in to review applicants.");
    const { data: auth, error: authError } = await admin.auth.getUser(bearer);
    if (authError || !auth.user) return fail(req, 401, "Your session expired. Sign in again.");
    const resolved = await resolveApplicantsWorkspace(req, auth.user.id, body.workspaceId, "", "An active plan is required to review shared applicants.");
    if (resolved instanceof Response) return resolved;
    const workspaceId = resolved.workspaceId;
    const { data: flowLabels, error: flowError } = await admin.from("application_flows")
      .select("id,job_title,company_name").eq("workspace_id", workspaceId).order("updated_at", { ascending: false }).limit(1000);
    if (flowError) return fail(req, 503, "Job filters could not be loaded.");
    return response(req, 200, { flows: (flowLabels || []).map((flow) => ({ id: flow.id, jobTitle: flow.job_title || "Untitled role", companyName: flow.company_name || "" })) });
  }
  if (body.action === "deleteFlow") return await deleteFlowForOwner(req, body);
  if (body.action === "deleteFailedApplicants") return await deleteFailedApplicants(req, body);
  if (body.action === "deleteCandidate") return await deleteCandidate(req, body);
  return fail(req, 400, "Unknown application action.");
});
