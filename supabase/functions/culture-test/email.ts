// E-mails of the culture fit test (pure helpers, no Deno or network access, so they can be unit-tested in Node).
// To the CANDIDATE (language of the job): the invitation, the reminder (day 4 of 7, only if not started) and "sent again"; worded like
// the interview e-mails, with the same details box (job, company, deadline).
// To the person who DESCRIBES a company's culture (language of the person who invited them): the invitation and the reminder (day 7 of 14).
// Both carry the company brand (logo on top, its colour on the button), like the interview e-mails. One button, no attachment.

import { type Brand, brandHeaderHtml, mailColors } from "./brand-mail.ts";

export type Language = "en" | "pt" | "es";

export function emailLanguage(value: unknown): Language {
  return value === "pt" || value === "es" ? value : "en";
}
/** The recruiter's interface language (profiles.ui_language: 'en', 'pt-BR', 'es' or empty) as an e-mail language. */
export function languageOfProfile(value: unknown): Language {
  return value === "pt-BR" ? "pt" : value === "es" ? "es" : "en";
}

const CONTROL_CHARACTERS = new RegExp(`[\\u0000-\\u001f\\u007f${String.fromCharCode(0x2028, 0x2029)}]`, "g");
/** One line of plain text: control characters removed, whitespace collapsed, length capped. */
export function singleLine(value: unknown, max: number): string {
  return String(value ?? "").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
/** Free text with line breaks kept (the message of the person who invites). */
export function multiLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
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

function layout(i: { htmlLang: string; eyebrow: string; heading: string; greeting: string; paragraphs: string[]; rows?: Array<[string, string]>; quote?: string; button: { url: string; label: string }; footer: string; brand: Brand }): { html: string; text: string } {
  const colors = mailColors(i.brand.color);
  // The details box of the interview e-mails (job, company, deadline): a plain, factual block that reads as a message about the application.
  const rows = i.rows || [];
  const rowsHtml = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#f3f7f4;border-radius:8px;"><tr><td style="padding:16px;font-size:15px;line-height:1.7;color:#17251e;">${rows.map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}`).join("<br>")}</td></tr></table>`
    : "";
  const paragraphs = i.paragraphs.filter(Boolean).map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("\n");
  const quote = i.quote ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;background:#f3f7f4;border-radius:8px;"><tr><td style="padding:16px;font-size:15px;line-height:1.6;color:#17251e;">${escapeHtml(i.quote).replace(/\n/g, "<br>")}</td></tr></table>` : "";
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
                ${quote}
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
  const text = [i.greeting, "", i.heading, "", ...i.paragraphs.filter(Boolean).flatMap((p) => [p, ""]), ...rows.map(([k, v]) => `${k}: ${v}`), ...(rows.length ? [""] : []), ...(i.quote ? [i.quote, ""] : []), `${i.button.label}: ${i.button.url}`, "", i.footer].join("\n");
  return { html, text };
}

// ---------------------------------------------------------------------------------------------------------------
// To the candidate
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
  // Written like the interview e-mails (which reach the main inbox): a plain subject that names the test (owner, 2026-12-09: the candidate
  // must tell it from the behavioral test by the subject alone), a factual details box, no
  // "exercise" or "short step" wording, which Gmail tends to file under Promotions (seen on staging, 2026-12-07).
  en: {
    htmlLang: "en", eyebrow: "Your application", greeting: (n) => `Hi ${n},`, greetingNoName: "Hi,", fallbackJob: "the open role", fallbackCompany: "the hiring team",
    subject: { invite: (j, c) => `Culture fit test: ${j} – ${c}`, reminder: (j, c) => `Reminder: culture fit test: ${j} – ${c}`, resend: (j, c) => `Your culture fit test link: ${j} – ${c}` },
    heading: { invite: (j) => `Next step in your application for ${j}.`, reminder: (j) => `Your application for ${j} is waiting for this step.`, resend: () => "Here is your link again." },
    intro: {
      invite: (j, c) => `${c} is reviewing your application for ${j}. The next step is a questionnaire about how you like to work: you sort statements about the workplace by how much they matter to you.`,
      reminder: (j, c) => `A reminder that the questionnaire of your application for ${j} at ${c} has not been answered yet.`,
      resend: (j, c) => `The hiring team sent you again the link to the questionnaire of your application for ${j} at ${c}.`,
    },
    how: "It takes about 5 minutes and there are no right or wrong answers.",
    labels: { job: "Job", company: "Company", until: "Answer by" },
    button: "Answer the questionnaire",
    footer: (c) => `Automated message sent by Nellio on behalf of ${c}. Please do not reply to this e-mail.`,
  },
  pt: {
    htmlLang: "pt-BR", eyebrow: "Sua candidatura", greeting: (n) => `Olá, ${n},`, greetingNoName: "Olá,", fallbackJob: "a vaga em aberto", fallbackCompany: "a equipe de contratação",
    subject: { invite: (j, c) => `Teste de fit cultural: ${j} – ${c}`, reminder: (j, c) => `Lembrete: teste de fit cultural: ${j} – ${c}`, resend: (j, c) => `Seu link do teste de fit cultural: ${j} – ${c}` },
    heading: { invite: (j) => `Próxima etapa da sua candidatura para ${j}.`, reminder: (j) => `Sua candidatura para ${j} aguarda esta etapa.`, resend: () => "Aqui está seu link de novo." },
    intro: {
      invite: (j, c) => `${c} está avaliando sua candidatura para ${j}. A próxima etapa é um questionário sobre como você gosta de trabalhar: você ordena frases sobre o ambiente de trabalho pela importância que elas têm para você.`,
      reminder: (j, c) => `Um lembrete de que o questionário da sua candidatura para ${j} – ${c} ainda não foi respondido.`,
      resend: (j, c) => `A equipe de contratação enviou de novo o link do questionário da sua candidatura para ${j} – ${c}.`,
    },
    how: "Leva cerca de 5 minutos e não há respostas certas ou erradas.",
    labels: { job: "Vaga", company: "Empresa", until: "Responder até" },
    button: "Responder o questionário",
    footer: (c) => `Mensagem automática enviada pelo Nellio em nome de ${c}. Por favor, não responda a este e-mail.`,
  },
  es: {
    htmlLang: "es", eyebrow: "Tu postulación", greeting: (n) => `Hola, ${n}:`, greetingNoName: "Hola:", fallbackJob: "la vacante", fallbackCompany: "el equipo de contratación",
    subject: { invite: (j, c) => `Test de fit cultural: ${j} – ${c}`, reminder: (j, c) => `Recordatorio: test de fit cultural: ${j} – ${c}`, resend: (j, c) => `Tu enlace del test de fit cultural: ${j} – ${c}` },
    heading: { invite: (j) => `Siguiente paso de tu postulación a ${j}.`, reminder: (j) => `Tu postulación a ${j} espera este paso.`, resend: () => "Aquí tienes tu enlace de nuevo." },
    intro: {
      invite: (j, c) => `${c} está revisando tu postulación a ${j}. El siguiente paso es un cuestionario sobre cómo te gusta trabajar: ordenas frases sobre el ambiente de trabajo según la importancia que tienen para ti.`,
      reminder: (j, c) => `Un recordatorio de que el cuestionario de tu postulación a ${j} en ${c} aún no fue respondido.`,
      resend: (j, c) => `El equipo de contratación te envió de nuevo el enlace al cuestionario de tu postulación a ${j} en ${c}.`,
    },
    how: "Toma unos 5 minutos y no hay respuestas correctas ni incorrectas.",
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

// ---------------------------------------------------------------------------------------------------------------
// To the person who describes a company's culture
export type RaterKind = "invite" | "reminder";
export interface RaterEmailInput {
  kind: RaterKind; language: unknown; raterName: string; inviterName: string; companyName: string; message?: string | null;
  pageUrl: string; expiresAt: Date; brandLogoUrl?: string | null; brandColor?: string | null;
}

const RATER: Record<Language, {
  htmlLang: string; eyebrow: string; greeting: (n: string) => string; subject: Record<RaterKind, (c: string) => string>;
  heading: Record<RaterKind, (c: string) => string>; intro: (who: string, c: string) => string; how: string; until: (d: string) => string;
  messageFrom: (who: string) => string; button: string; footer: string; someone: string;
}> = {
  en: {
    htmlLang: "en", eyebrow: "Company culture", greeting: (n) => `Hi ${n},`,
    subject: { invite: (c) => `Describe the culture of ${c}`, reminder: (c) => `Reminder: describe the culture of ${c}` },
    heading: { invite: (c) => `How is it to work at ${c}?`, reminder: (c) => `The culture of ${c} is still waiting for you.` },
    intro: (who, c) => `${who} asked you to describe the culture of ${c} in Nellio. You choose, among statements about the workplace, the ones that best and least describe how it really is to work there today. Candidates will be compared with this picture, so be realistic rather than aspirational.`,
    how: "It takes about 5 minutes. You do not need a Nellio account.",
    until: (d) => `The link works until ${d}.`,
    messageFrom: (who) => `Message from ${who}:`,
    button: "Describe the culture", footer: "Automated message from Nellio. Please do not reply to this e-mail.", someone: "Someone on the hiring team",
  },
  pt: {
    htmlLang: "pt-BR", eyebrow: "Cultura da empresa", greeting: (n) => `Olá, ${n},`,
    subject: { invite: (c) => `Descreva a cultura de ${c}`, reminder: (c) => `Lembrete: descreva a cultura de ${c}` },
    heading: { invite: (c) => `Como é trabalhar em ${c}?`, reminder: (c) => `A cultura de ${c} ainda aguarda você.` },
    intro: (who, c) => `${who} pediu que você descreva a cultura de ${c} no Nellio. Entre frases sobre o ambiente de trabalho, você escolhe as que mais e as que menos descrevem como é, de verdade, trabalhar lá hoje. Os candidatos serão comparados com esse retrato, então seja realista, e não aspiracional.`,
    how: "Leva cerca de 5 minutos. Não é preciso ter conta no Nellio.",
    until: (d) => `O link vale até ${d}.`,
    messageFrom: (who) => `Mensagem de ${who}:`,
    button: "Descrever a cultura", footer: "Mensagem automática do Nellio. Por favor, não responda a este e-mail.", someone: "Alguém da equipe de contratação",
  },
  es: {
    htmlLang: "es", eyebrow: "Cultura de la empresa", greeting: (n) => `Hola, ${n}:`,
    subject: { invite: (c) => `Describe la cultura de ${c}`, reminder: (c) => `Recordatorio: describe la cultura de ${c}` },
    heading: { invite: (c) => `¿Cómo es trabajar en ${c}?`, reminder: (c) => `La cultura de ${c} todavía te espera.` },
    intro: (who, c) => `${who} te pidió que describas la cultura de ${c} en Nellio. Entre frases sobre el ambiente de trabajo, eliges las que más y las que menos describen cómo es, de verdad, trabajar allí hoy. Los candidatos se compararán con este retrato, así que sé realista y no aspiracional.`,
    how: "Toma unos 5 minutos. No necesitas una cuenta de Nellio.",
    until: (d) => `El enlace funciona hasta el ${d}.`,
    messageFrom: (who) => `Mensaje de ${who}:`,
    button: "Describir la cultura", footer: "Mensaje automático de Nellio. Por favor, no respondas a este correo.", someone: "Alguien del equipo de contratación",
  },
};

export function buildRaterEmail(input: RaterEmailInput): BuiltEmail {
  const language = emailLanguage(input.language);
  const copy = RATER[language];
  const company = singleLine(input.companyName, 80) || "Nellio";
  const who = singleLine(input.inviterName, 120) || copy.someone;
  const message = multiLine(input.message, 1000);
  const built = layout({
    htmlLang: copy.htmlLang, eyebrow: copy.eyebrow, heading: copy.heading[input.kind](company),
    greeting: copy.greeting(singleLine(input.raterName, 120)),
    paragraphs: [copy.intro(who, company), copy.how, copy.until(formatDay(input.expiresAt, language)), message ? copy.messageFrom(who) : ""],
    quote: message || undefined,
    button: { url: input.pageUrl, label: copy.button },
    footer: copy.footer,
    brand: { name: company, logoUrl: input.brandLogoUrl, color: input.brandColor },
  });
  return { subject: singleLine(copy.subject[input.kind](company), 200), text: built.text, html: built.html, fromName: safeDisplayName(`${company} via Nellio`) };
}
