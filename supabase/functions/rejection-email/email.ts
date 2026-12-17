// The automatic rejection e-mail (pure helpers, no Deno or network access, so they can be unit-tested in Node).
// Owner decisions (2026-12-17): sent 24 hours after the candidate enters Failed, only when the job's company switched it on in the
// Companies page. The text is the company's own when it edited it (one text, whatever the job language), otherwise the default of the
// job's language. {name}, {job} and {company} are replaced. From the no-reply address: no button, no reply expected.
// The default texts below are ALSO the English key and its pt-BR / es translations in the app (the text box starts with them);
// tests/rejection-email.test.js keeps them equal.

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
/** Free text with line breaks kept. */
export function multiLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
export function safeDisplayName(value: string): string {
  return singleLine(value, 60).replace(/["<>@\\,;:()[\]]/g, "").trim() || "Nellio";
}

export const DEFAULT_BODY: Record<Language, string> = {
  en: "Hi {name},\n\nThank you for your interest in the {job} position at {company} and for the time you put into your application.\n\nAt this time, we have decided not to move forward with your application to the next steps of this process.\n\nYou are very welcome to apply for other {company} jobs in the future. We hope to hear from you again.\n\nWe wish you all the best in your search.\n\nThe {company} team",
  pt: "Olá, {name},\n\nObrigado pelo interesse na vaga de {job} na {company} e pelo tempo dedicado à sua candidatura.\n\nNeste momento, decidimos não seguir com a sua candidatura para as próximas etapas deste processo.\n\nFique à vontade para se candidatar a outras vagas da {company} no futuro. Esperamos ter notícias suas de novo.\n\nDesejamos sucesso na sua busca.\n\nEquipe {company}",
  es: "Hola, {name}:\n\nGracias por tu interés en la vacante de {job} en {company} y por el tiempo que dedicaste a tu postulación.\n\nEn este momento, decidimos no continuar con tu postulación a las siguientes etapas de este proceso.\n\nTe invitamos a postularte a otras vacantes de {company} en el futuro. Esperamos saber de ti de nuevo.\n\nTe deseamos mucho éxito en tu búsqueda.\n\nEl equipo de {company}",
};

const COPY: Record<Language, { htmlLang: string; eyebrow: string; subject: (j: string, c: string) => string; fallbackName: string; fallbackJob: string; fallbackCompany: string; footer: (c: string) => string }> = {
  en: {
    htmlLang: "en", eyebrow: "Your application", subject: (j, c) => `About your application for ${j} – ${c}`,
    fallbackName: "there", fallbackJob: "the open role", fallbackCompany: "the hiring team",
    footer: (c) => `Automated message sent by Nellio on behalf of ${c}. This address does not accept replies.`,
  },
  pt: {
    htmlLang: "pt-BR", eyebrow: "Sua candidatura", subject: (j, c) => `Sobre sua candidatura para ${j} – ${c}`,
    fallbackName: "candidato(a)", fallbackJob: "a vaga em aberto", fallbackCompany: "a equipe de contratação",
    footer: (c) => `Mensagem automática enviada pelo Nellio em nome de ${c}. Este endereço não recebe respostas.`,
  },
  es: {
    htmlLang: "es", eyebrow: "Tu postulación", subject: (j, c) => `Sobre tu postulación a ${j} – ${c}`,
    fallbackName: "candidato(a)", fallbackJob: "la vacante", fallbackCompany: "el equipo de contratación",
    footer: (c) => `Mensaje automático enviado por Nellio en nombre de ${c}. Esta dirección no recibe respuestas.`,
  },
};

/** Replaces {name}, {job} and {company} (any other text in braces stays as written). */
export function fillPlaceholders(body: string, values: { name: string; job: string; company: string }): string {
  return body.replace(/\{(name|job|company)\}/g, (_, key: "name" | "job" | "company") => values[key]);
}

export interface RejectionEmailInput {
  language: unknown; customBody?: string | null; candidateName: string; jobTitle: string; companyName: string;
  brandLogoUrl?: string | null; brandColor?: string | null;
}
export interface BuiltEmail { subject: string; text: string; html: string; fromName: string }

export function buildRejectionEmail(i: RejectionEmailInput): BuiltEmail {
  const language = emailLanguage(i.language);
  const copy = COPY[language];
  const company = singleLine(i.companyName, 120) || copy.fallbackCompany;
  const job = singleLine(i.jobTitle, 160) || copy.fallbackJob;
  const name = singleLine(i.candidateName, 120).split(" ")[0] || copy.fallbackName;
  const custom = multiLine(i.customBody, 5000);
  const body = fillPlaceholders(custom || DEFAULT_BODY[language], { name, job, company });
  const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const brand: Brand = { name: company, logoUrl: i.brandLogoUrl || null, color: i.brandColor || null };
  const colors = mailColors(brand.color);
  const paragraphsHtml = paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("\n                ");
  const html = `<!doctype html>
<html lang="${copy.htmlLang}">
  <body style="margin:0;padding:0;background:#f8f8f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#17251e;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f8f8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e9e4;border-radius:12px;">
            ${brandHeaderHtml(brand)}
            <tr>
              <td style="padding:24px 32px 16px;">
                <p style="margin:0 0 16px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${colors.strong};font-weight:700;">${escapeHtml(copy.eyebrow)}</p>
                ${paragraphsHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;border-top:1px solid #edf1ed;font-size:12px;line-height:1.5;color:#748178;">
                ${escapeHtml(copy.footer(company))}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = [...paragraphs.flatMap((p) => [p, ""]), copy.footer(company)].join("\n");
  return { subject: singleLine(copy.subject(job, company), 250), text, html, fromName: safeDisplayName(company) };
}
