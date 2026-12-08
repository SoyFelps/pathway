// E-mails of the behavioral profile test (pure helpers, no Deno or network access, so they can be unit-tested in Node).
// To the CANDIDATE (language of the job): the invitation, the reminder (day 4 of 7, only if not started) and "sent again"; worded like
// the culture fit and interview e-mails (plain subject about the application, a factual details box, one button), with the company brand.

import { type Brand, brandHeaderHtml, mailColors } from "./brand-mail.ts";

export type Language = "en" | "pt" | "es";

export function emailLanguage(value: unknown): Language {
  return value === "pt" || value === "es" ? value : "en";
}

const CONTROL_CHARACTERS = new RegExp(`[\\u0000-\\u001f\\u007f${String.fromCharCode(0x2028, 0x2029)}]`, "g");
/** One line of plain text: control characters removed, whitespace collapsed, length capped. */
export function singleLine(value: unknown, max: number): string {
  return String(value ?? "").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
export function safeDisplayName(value: string): string {
  return singleLine(value, 60).replace(/["<>@\\,;:()[\]]/g, "").trim() || "Nellio";
}

const LOCALE: Record<Language, string> = { en: "en-US", pt: "pt-BR", es: "es" };
/** "December 14, 2026" in the e-mail language (UTC day: the link works until the end of it everywhere). */
export function formatDay(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(LOCALE[language], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

export interface BuiltEmail { subject: string; text: string; html: string; fromName: string }

function layout(i: { htmlLang: string; eyebrow: string; heading: string; greeting: string; paragraphs: string[]; rows: Array<[string, string]>; button: { url: string; label: string }; footer: string; brand: Brand }): { html: string; text: string } {
  const colors = mailColors(i.brand.color);
  const rowsHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#f3f7f4;border-radius:8px;"><tr><td style="padding:16px;font-size:15px;line-height:1.7;color:#17251e;">${i.rows.map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`).join("<br>")}</td></tr></table>`;
  const paragraphs = i.paragraphs.filter(Boolean).map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(p)}</p>`).join("\n");
  const button = `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${colors.accent};border:1px solid ${colors.edge};border-radius:8px;"><a href="${escapeHtml(i.button.url)}" style="display:inline-block;padding:12px 22px;color:${colors.text};font-size:15px;font-weight:700;text-decoration:none;">${escapeHtml(i.button.label)}</a></td></tr></table>`;
  const html = `<!doctype html>
<html lang="${i.htmlLang}">
  <body style="margin:0;padding:0;background:#f8f8f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#17251e;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f8f8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e9e4;border-radius:12px;">
            ${brandHeaderHtml(i.brand)}
            <tr>
              <td style="padding:24px 32px 32px;">
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${colors.strong};font-weight:700;">${escapeHtml(i.eyebrow)}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(i.heading)}</h1>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(i.greeting)}</p>
                ${paragraphs}
                ${rowsHtml}
                ${button}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;border-top:1px solid #edf1ed;font-size:12px;line-height:1.5;color:#748178;">
                ${escapeHtml(i.footer)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = [i.greeting, "", i.heading, "", ...i.paragraphs.filter(Boolean).flatMap((p) => [p, ""]), ...i.rows.map(([k, v]) => `${k}: ${v}`), "", `${i.button.label}: ${i.button.url}`, "", i.footer].join("\n");
  return { html, text };
}

export type CandidateKind = "invite" | "reminder" | "resend";
export interface CandidateEmailInput {
  kind: CandidateKind; language: unknown; candidateName: string; jobTitle: string; companyName: string;
  pageUrl: string; expiresAt: Date; brandLogoUrl?: string | null; brandColor?: string | null;
}

const CANDIDATE: Record<Language, {
  htmlLang: string; eyebrow: string; greeting: (n: string) => string; greetingNoName: string; fallbackJob: string; fallbackCompany: string;
  subject: Record<CandidateKind, (j: string, c: string) => string>; heading: Record<CandidateKind, (j: string) => string>;
  intro: Record<CandidateKind, (j: string, c: string) => string>; how: string; labels: { job: string; company: string; until: string };
  button: string; footer: (c: string) => string;
}> = {
  en: {
    htmlLang: "en", eyebrow: "Your application", greeting: (n) => `Hi ${n},`, greetingNoName: "Hi,", fallbackJob: "the open role", fallbackCompany: "the hiring team",
    subject: { invite: (j, c) => `Next step in your application: ${j} – ${c}`, reminder: (j, c) => `Reminder: next step in your application: ${j} – ${c}`, resend: (j, c) => `Your link for the next step: ${j} – ${c}` },
    heading: { invite: (j) => `Next step in your application for ${j}.`, reminder: (j) => `Your application for ${j} is waiting for this step.`, resend: () => "Here is your link again." },
    intro: {
      invite: (j, c) => `${c} is reviewing your application for ${j}. The next step is a questionnaire about your work style: for each pair of statements, you show which one sounds more like you.`,
      reminder: (j, c) => `A reminder that the work style questionnaire of your application for ${j} at ${c} has not been answered yet.`,
      resend: (j, c) => `The hiring team sent you again the link to the work style questionnaire of your application for ${j} at ${c}.`,
    },
    how: "It takes about 8 minutes, there are no right or wrong answers, and at the end you see your own profile.",
    labels: { job: "Job", company: "Company", until: "Answer by" },
    button: "Answer the questionnaire",
    footer: (c) => `Automated message sent by Nellio on behalf of ${c}. Please do not reply to this e-mail.`,
  },
  pt: {
    htmlLang: "pt-BR", eyebrow: "Sua candidatura", greeting: (n) => `Olá, ${n},`, greetingNoName: "Olá,", fallbackJob: "a vaga em aberto", fallbackCompany: "a equipe de contratação",
    subject: { invite: (j, c) => `Próxima etapa da sua candidatura: ${j} – ${c}`, reminder: (j, c) => `Lembrete: próxima etapa da sua candidatura: ${j} – ${c}`, resend: (j, c) => `Seu link para a próxima etapa: ${j} – ${c}` },
    heading: { invite: (j) => `Próxima etapa da sua candidatura para ${j}.`, reminder: (j) => `Sua candidatura para ${j} aguarda esta etapa.`, resend: () => "Aqui está seu link de novo." },
    intro: {
      invite: (j, c) => `${c} está avaliando sua candidatura para ${j}. A próxima etapa é um questionário sobre seu estilo de trabalho: em cada par de frases, você mostra qual combina mais com você.`,
      reminder: (j, c) => `Um lembrete de que o questionário de estilo de trabalho da sua candidatura para ${j} – ${c} ainda não foi respondido.`,
      resend: (j, c) => `A equipe de contratação enviou de novo o link do questionário de estilo de trabalho da sua candidatura para ${j} – ${c}.`,
    },
    how: "Leva cerca de 8 minutos, não há respostas certas ou erradas e, no fim, você vê o seu próprio perfil.",
    labels: { job: "Vaga", company: "Empresa", until: "Responder até" },
    button: "Responder o questionário",
    footer: (c) => `Mensagem automática enviada pelo Nellio em nome de ${c}. Por favor, não responda a este e-mail.`,
  },
  es: {
    htmlLang: "es", eyebrow: "Tu postulación", greeting: (n) => `Hola, ${n}:`, greetingNoName: "Hola:", fallbackJob: "la vacante", fallbackCompany: "el equipo de contratación",
    subject: { invite: (j, c) => `Siguiente paso de tu postulación: ${j} – ${c}`, reminder: (j, c) => `Recordatorio: siguiente paso de tu postulación: ${j} – ${c}`, resend: (j, c) => `Tu enlace para el siguiente paso: ${j} – ${c}` },
    heading: { invite: (j) => `Siguiente paso de tu postulación a ${j}.`, reminder: (j) => `Tu postulación a ${j} espera este paso.`, resend: () => "Aquí tienes tu enlace de nuevo." },
    intro: {
      invite: (j, c) => `${c} está revisando tu postulación a ${j}. El siguiente paso es un cuestionario sobre tu estilo de trabajo: en cada par de frases, muestras cuál se parece más a ti.`,
      reminder: (j, c) => `Un recordatorio de que el cuestionario de estilo de trabajo de tu postulación a ${j} en ${c} aún no fue respondido.`,
      resend: (j, c) => `El equipo de contratación te envió de nuevo el enlace al cuestionario de estilo de trabajo de tu postulación a ${j} en ${c}.`,
    },
    how: "Toma unos 8 minutos, no hay respuestas correctas ni incorrectas y, al final, ves tu propio perfil.",
    labels: { job: "Vacante", company: "Empresa", until: "Responder hasta" },
    button: "Responder el cuestionario",
    footer: (c) => `Mensaje automático enviado por Nellio en nombre de ${c}. Por favor, no respondas a este correo.`,
  },
};

export function buildCandidateEmail(input: CandidateEmailInput): BuiltEmail {
  const language = emailLanguage(input.language);
  const copy = CANDIDATE[language];
  const name = singleLine(input.candidateName, 120);
  const job = singleLine(input.jobTitle, 120) || copy.fallbackJob;
  const company = singleLine(input.companyName, 80) || copy.fallbackCompany;
  const built = layout({
    htmlLang: copy.htmlLang, eyebrow: copy.eyebrow, heading: copy.heading[input.kind](job),
    greeting: name ? copy.greeting(name) : copy.greetingNoName,
    paragraphs: [copy.intro[input.kind](job, company), copy.how],
    rows: [[copy.labels.job, job], [copy.labels.company, company], [copy.labels.until, formatDay(input.expiresAt, language)]],
    button: { url: input.pageUrl, label: copy.button },
    footer: copy.footer(company),
    brand: { name: company, logoUrl: input.brandLogoUrl, color: input.brandColor },
  });
  return { subject: singleLine(copy.subject[input.kind](job, company), 200), text: built.text, html: built.html, fromName: safeDisplayName(`${company} via Nellio`) };
}
