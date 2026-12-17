// E-mail to the team about new candidates (owner decisions 2026-12-17). Pure helpers (no Deno, no network) so they can be unit-tested in
// Node. Written in the person's language (profiles.ui_language; empty = English), from the Nellio no-reply address with the Nellio brand
// (it is an internal e-mail to the team, not a candidate e-mail). It shows, per job, how many new candidates arrived and the first five
// names, with a link that opens that job's board in the right workspace. No resume, answers or contact details. No link to change or
// turn the e-mail off (owner decision): that is done in the Notifications page.

export type Language = "en" | "pt" | "es";

export function mailLanguage(value: unknown): Language {
  if (value === "pt-BR" || value === "pt") return "pt";
  return value === "es" ? "es" : "en";
}

export interface DigestJob { flowId: string; jobTitle: string; companyName?: string | null; count: number; names: string[] }
export interface DigestInput {
  language?: unknown;
  mode: "daily" | "instant";
  workspaceId: string;
  workspaceName: string;
  jobs: DigestJob[];
  appUrl: string; // https://nellio.app/
}
export interface DigestEmail { subject: string; text: string; html: string }

const COPY: Record<Language, {
  htmlLang: string;
  eyebrow: (mode: "daily" | "instant") => string;
  subject: (total: number, workspace: string) => string;
  intro: (mode: "daily" | "instant", workspace: string) => string;
  count: (n: number) => string;
  more: (n: number) => string;
  and: string;
  open: string;
  footer: string;
  untitled: string;
}> = {
  en: {
    htmlLang: "en",
    eyebrow: (mode) => mode === "daily" ? "Daily summary" : "New candidates",
    subject: (total, workspace) => total === 1 ? `1 new candidate in ${workspace}` : `${total} new candidates in ${workspace}`,
    intro: (mode, workspace) => mode === "daily"
      ? `These candidates applied to the jobs you follow in ${workspace} in the last 24 hours.`
      : `New candidates just applied to the jobs you follow in ${workspace}.`,
    count: (n) => n === 1 ? "1 new candidate" : `${n} new candidates`,
    more: (n) => n === 1 ? "1 more" : `${n} more`,
    and: "and",
    open: "See candidates",
    footer: "Automated message sent by Nellio; please do not reply.",
    untitled: "Untitled job",
  },
  pt: {
    htmlLang: "pt-BR",
    eyebrow: (mode) => mode === "daily" ? "Resumo diário" : "Candidatos novos",
    subject: (total, workspace) => total === 1 ? `1 candidato novo em ${workspace}` : `${total} candidatos novos em ${workspace}`,
    intro: (mode, workspace) => mode === "daily"
      ? `Estes candidatos se candidataram às vagas que você acompanha em ${workspace} nas últimas 24 horas.`
      : `Chegaram candidatos novos nas vagas que você acompanha em ${workspace}.`,
    count: (n) => n === 1 ? "1 candidato novo" : `${n} candidatos novos`,
    more: (n) => n === 1 ? "mais 1" : `mais ${n}`,
    and: "e",
    open: "Ver candidatos",
    footer: "Mensagem automática enviada pela Nellio; não responda.",
    untitled: "Vaga sem título",
  },
  es: {
    htmlLang: "es",
    eyebrow: (mode) => mode === "daily" ? "Resumen diario" : "Candidatos nuevos",
    subject: (total, workspace) => total === 1 ? `1 candidato nuevo en ${workspace}` : `${total} candidatos nuevos en ${workspace}`,
    intro: (mode, workspace) => mode === "daily"
      ? `Estos candidatos se postularon a las vacantes que sigues en ${workspace} en las últimas 24 horas.`
      : `Llegaron candidatos nuevos a las vacantes que sigues en ${workspace}.`,
    count: (n) => n === 1 ? "1 candidato nuevo" : `${n} candidatos nuevos`,
    more: (n) => n === 1 ? "1 más" : `${n} más`,
    and: "y",
    open: "Ver candidatos",
    footer: "Mensaje automático enviado por Nellio; no respondas.",
    untitled: "Vacante sin título",
  },
};

const CONTROL_CHARACTERS = new RegExp(`[\\u0000-\\u001f\\u007f${String.fromCharCode(0x2028, 0x2029)}]`, "g");
export const clean = (value: unknown, max: number) => String(value ?? "").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);
export const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The link that opens one job's board in the right workspace (the app reads both from the address). */
export function boardUrl(appUrl: string, workspaceId: string, flowId: string): string {
  const base = String(appUrl || "https://nellio.app/").replace(/\/?$/, "/");
  return `${base}#applicants=${encodeURIComponent(flowId)}&workspace=${encodeURIComponent(workspaceId)}`;
}

/** "Ana, Bruno and 3 more" (first names only; at most five names are listed). */
export function namesLine(language: Language, names: string[], count: number): string {
  const copy = COPY[language];
  const shown = names.map((name) => clean(name, 120).split(" ")[0]).filter(Boolean).slice(0, 5);
  if (!shown.length) return "";
  const rest = Math.max(0, count - shown.length);
  if (rest) return `${shown.join(", ")} ${copy.and} ${copy.more(rest)}`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(", ")} ${copy.and} ${shown[shown.length - 1]}`;
}

export function buildDigestEmail(input: DigestInput): DigestEmail {
  const language = mailLanguage(input.language);
  const copy = COPY[language];
  const workspace = clean(input.workspaceName, 120) || "Nellio";
  const jobs = (input.jobs || []).filter((job) => job && job.count > 0).slice(0, 50);
  const total = jobs.reduce((sum, job) => sum + Math.max(0, Math.floor(Number(job.count) || 0)), 0);
  const subject = clean(copy.subject(total, workspace), 200);
  const intro = copy.intro(input.mode, workspace);
  const rows = jobs.map((job) => {
    const title = clean(job.jobTitle, 160) || copy.untitled;
    const company = clean(job.companyName, 120);
    return { heading: company ? `${title} · ${company}` : title, count: copy.count(job.count), names: namesLine(language, job.names || [], job.count), url: boardUrl(input.appUrl, input.workspaceId, job.flowId) };
  });
  const text = [intro, "", ...rows.flatMap((row) => [row.heading, row.count + (row.names ? ` – ${row.names}` : ""), `${copy.open}: ${row.url}`, ""]), copy.footer].join("\n");
  const rowsHtml = rows.map((row) => `<tr>
                <td style="padding:14px 0;border-top:1px solid #edf1ed;">
                  <p style="margin:0 0 4px;font-size:15px;font-weight:700;color:#17251e;">${escapeHtml(row.heading)}</p>
                  <p style="margin:0 0 4px;font-size:14px;line-height:1.5;color:#34463a;">${escapeHtml(row.count)}${row.names ? ` – ${escapeHtml(row.names)}` : ""}</p>
                  <a href="${escapeHtml(row.url)}" style="font-size:14px;font-weight:700;color:#315f4a;text-decoration:underline;">${escapeHtml(copy.open)}</a>
                </td>
              </tr>`).join("\n              ");
  const html = `<!doctype html>
<html lang="${copy.htmlLang}">
  <body style="margin:0;padding:0;background:#f8f8f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#17251e;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f8f8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e9e4;border-radius:12px;">
            <tr>
              <td style="padding:0;line-height:0;font-size:0;">
                <img src="https://nellio.app/brand/nellio-email-header.png" width="520" height="110" alt="Nellio" style="display:block;width:100%;max-width:520px;height:auto;border:0;outline:none;">
              </td>
            </tr>
            <tr>
              <td style="padding:32px 32px 16px;">
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#315f4a;font-weight:700;">${escapeHtml(copy.eyebrow(input.mode))}</p>
                <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(subject)}</h1>
                <p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(intro)}</p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              ${rowsHtml}
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;border-top:1px solid #edf1ed;font-size:12px;line-height:1.5;color:#748178;">${escapeHtml(copy.footer)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject, text, html };
}
