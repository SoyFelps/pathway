// The e-mail to the OWNER of a workspace when the AI credits of the period reach 80% (AI credits, plano-creditos-ia.md, phase 4). Pure helpers with no Deno
// or network access, so they can be unit-tested in Node. E-mail clients cannot read CSS variables, so the brand colours are written out on purpose.
// The language is the one of the owner's profile; no chosen language = English (owner decision, as for the other recruiter e-mails).

export type Language = "en" | "pt" | "es";

export interface AlertInput {
  workspaceName: string;
  percent: number;
  used: number;
  limit: number;
  periodEnd: string; // ISO date of the renewal
  language?: unknown;
  appUrl: string; // the address of the app, with a final slash
}

export interface AlertEmail { subject: string; text: string; html: string }

// The header is the same PNG the other Nellio e-mails use (e-mail clients do not show SVG).
export const HEADER_URL = "https://nellio.app/brand/nellio-email-header.png";

export const languageOf = (value: unknown): Language => (value === "pt-BR" || value === "pt" ? "pt" : value === "es" ? "es" : "en");

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const oneLine = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

const LOCALE: Record<Language, string> = { en: "en-US", pt: "pt-BR", es: "es-ES" };

/** 312000 -> "312K" / "312 mil" / "312 mil"; 1000000 -> "1M" / "1 mi" / "1 M". The same shortening the screens use. */
export function compactNumber(value: number, language: Language): string {
  try { return new Intl.NumberFormat(LOCALE[language], { notation: "compact", maximumFractionDigits: 1 }).format(value); }
  catch { return String(Math.round(value)); }
}

function renewalDate(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(LOCALE[language], { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

const COPY: Record<Language, {
  subject: (percent: number) => string;
  eyebrow: string;
  heading: (workspace: string, percent: number) => string;
  body: (used: string, limit: string, date: string) => string;
  bodyNoDate: (used: string, limit: string) => string;
  pause: string;
  button: string;
  footer: string;
}> = {
  en: {
    subject: (percent) => `Your AI credits are at ${percent}%`,
    eyebrow: "AI credits",
    heading: (workspace, percent) => `${workspace} has used ${percent}% of its AI credits`,
    body: (used, limit, date) => `This workspace has used ${used} of ${limit} AI credits in the current period, which renews on ${date}. AI interviews, written interview questions and meeting transcripts and minutes all use them.`,
    bodyNoDate: (used, limit) => `This workspace has used ${used} of ${limit} AI credits in the current period. AI interviews, written interview questions and meeting transcripts and minutes all use them.`,
    pause: "When the credits run out, AI features pause until the period renews. You can see the usage and manage the AI settings in My Plan.",
    button: "Open My Plan",
    footer: "Automated message sent by Nellio. Please do not reply to this e-mail.",
  },
  pt: {
    subject: (percent) => `Seus créditos de IA chegaram a ${percent}%`,
    eyebrow: "Créditos de IA",
    heading: (workspace, percent) => `${workspace} usou ${percent}% dos créditos de IA`,
    body: (used, limit, date) => `Este workspace usou ${used} de ${limit} créditos de IA no período atual, que renova em ${date}. Entrevistas com IA, perguntas de entrevista escritas por IA e transcrições e atas de reuniões usam esses créditos.`,
    bodyNoDate: (used, limit) => `Este workspace usou ${used} de ${limit} créditos de IA no período atual. Entrevistas com IA, perguntas de entrevista escritas por IA e transcrições e atas de reuniões usam esses créditos.`,
    pause: "Quando os créditos acabarem, os recursos de IA ficam pausados até o período renovar. Você pode ver o uso e ajustar as configurações de IA em Meu plano.",
    button: "Abrir Meu plano",
    footer: "Mensagem automática enviada pelo Nellio. Por favor, não responda a este e-mail.",
  },
  es: {
    subject: (percent) => `Tus créditos de IA llegaron al ${percent}%`,
    eyebrow: "Créditos de IA",
    heading: (workspace, percent) => `${workspace} usó el ${percent}% de sus créditos de IA`,
    body: (used, limit, date) => `Este espacio de trabajo usó ${used} de ${limit} créditos de IA en el período actual, que se renueva el ${date}. Las entrevistas con IA, las preguntas de entrevista escritas por IA y las transcripciones y actas de reuniones usan estos créditos.`,
    bodyNoDate: (used, limit) => `Este espacio de trabajo usó ${used} de ${limit} créditos de IA en el período actual. Las entrevistas con IA, las preguntas de entrevista escritas por IA y las transcripciones y actas de reuniones usan estos créditos.`,
    pause: "Cuando se acaben los créditos, las funciones de IA se pausan hasta que el período se renueve. Puedes ver el uso y ajustar la configuración de IA en Mi plan.",
    button: "Abrir Mi plan",
    footer: "Mensaje automático enviado por Nellio. Por favor, no respondas a este correo.",
  },
};

export function buildAlertEmail(input: AlertInput): AlertEmail {
  const language = languageOf(input.language);
  const c = COPY[language];
  const workspace = oneLine(input.workspaceName, 80) || "Nellio";
  const percent = Math.max(0, Math.min(100, Math.round(Number(input.percent) || 0)));
  const used = compactNumber(Number(input.used) || 0, language);
  const limit = compactNumber(Number(input.limit) || 0, language);
  const date = renewalDate(input.periodEnd, language);
  const body = date ? c.body(used, limit, date) : c.bodyNoDate(used, limit);
  const link = `${input.appUrl.replace(/\/?$/, "/")}#my-plan`;
  const subject = oneLine(c.subject(percent), 200);
  const text = [c.heading(workspace, percent), "", body, "", c.pause, "", `${c.button}: ${link}`, "", c.footer].join("\n");
  const html = `<!doctype html>
<html lang="${language === "pt" ? "pt-BR" : language}">
  <body style="margin:0;padding:0;background:#f8f8f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#17251e;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f8f8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e9e4;border-radius:12px;">
            <tr>
              <td style="padding:0;line-height:0;font-size:0;">
                <img src="${HEADER_URL}" width="520" height="110" alt="Nellio" style="display:block;width:100%;max-width:520px;height:auto;border:0;outline:none;">
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#936c2e;font-weight:700;">${escapeHtml(c.eyebrow)}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(c.heading(workspace, percent))}</h1>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(body)}</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(c.pause)}</p>
                <p style="margin:0;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#315f4a;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">${escapeHtml(c.button)}</a></p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;border-top:1px solid #edf1ed;font-size:12px;line-height:1.5;color:#748178;">${escapeHtml(c.footer)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject, text, html };
}
