// Team invitation e-mail (owner decision, 2026-12-10: invitations go by e-mail, the link is no longer shown to the person who invites).
// The e-mail is written in the language of the person who invites (profiles.ui_language; empty = English): Nellio does not know the
// invitee's language yet. The builder is pure (no Deno, no network) so it can be unit-tested in Node. E-mail clients cannot read CSS
// variables, so colours are written out. The link inside is the only copy of the secret: it is never logged.

type Language = "en" | "pt" | "es";

export interface TeamInviteEmailInput {
  language?: unknown;
  workspaceName: string;
  inviterName: string; // first and last name; empty = the inviter's e-mail is used
  inviterEmail: string;
  inviteUrl: string;
  expiresAt: string; // ISO
}

export interface TeamInviteEmail { subject: string; text: string; html: string }

export function inviteLanguage(value: unknown): Language {
  if (value === "pt-BR" || value === "pt") return "pt";
  return value === "es" ? "es" : "en";
}

const LOCALE: Record<Language, string> = { en: "en-US", pt: "pt-BR", es: "es-ES" };

const COPY: Record<Language, {
  htmlLang: string;
  subject: (who: string, workspace: string) => string;
  eyebrow: string;
  intro: (who: string, workspace: string) => string;
  how: string;
  until: (date: string) => string;
  button: string;
  footer: string;
}> = {
  en: {
    htmlLang: "en",
    subject: (who, workspace) => `${who} invited you to ${workspace} on Nellio`,
    eyebrow: "Team invitation",
    intro: (who, workspace) => `${who} invited you to join the workspace ${workspace} on Nellio, where the team builds job applications and reviews candidates together.`,
    how: "Click the button and sign in, or create your account, with this same e-mail address. The invitation works only for this address and can be used once.",
    until: (date) => `The invitation is valid until ${date}.`,
    button: "Accept invitation",
    footer: "If you were not expecting this invitation, you can ignore this e-mail: nothing happens without your click. Automated message sent by Nellio; please do not reply.",
  },
  pt: {
    htmlLang: "pt-BR",
    subject: (who, workspace) => `${who} convidou você para ${workspace} na Nellio`,
    eyebrow: "Convite para a equipe",
    intro: (who, workspace) => `${who} convidou você para entrar no workspace ${workspace} na Nellio, onde a equipe monta as candidaturas das vagas e avalia os candidatos junto.`,
    how: "Clique no botão e entre, ou crie sua conta, com este mesmo e-mail. O convite vale só para este endereço e pode ser usado uma vez.",
    until: (date) => `O convite vale até ${date}.`,
    button: "Aceitar convite",
    footer: "Se você não esperava este convite, pode ignorar este e-mail: nada acontece sem o seu clique. Mensagem automática enviada pela Nellio; não responda.",
  },
  es: {
    htmlLang: "es",
    subject: (who, workspace) => `${who} le invitó a ${workspace} en Nellio`,
    eyebrow: "Invitación al equipo",
    intro: (who, workspace) => `${who} le invitó a unirse al workspace ${workspace} en Nellio, donde el equipo arma las postulaciones de las vacantes y evalúa a los candidatos en conjunto.`,
    how: "Haga clic en el botón e inicie sesión, o cree su cuenta, con este mismo correo. La invitación vale solo para esta dirección y se puede usar una vez.",
    until: (date) => `La invitación es válida hasta el ${date}.`,
    button: "Aceptar invitación",
    footer: "Si no esperaba esta invitación, puede ignorar este correo: no pasa nada sin su clic. Mensaje automático enviado por Nellio; no responda.",
  },
};

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;
const clean = (value: unknown, max: number) => String(value ?? "").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildTeamInviteEmail(input: TeamInviteEmailInput): TeamInviteEmail {
  const language = inviteLanguage(input.language);
  const copy = COPY[language];
  const who = clean(input.inviterName, 120) || clean(input.inviterEmail, 254) || "Nellio";
  const workspace = clean(input.workspaceName, 120) || "Nellio";
  const when = new Date(input.expiresAt);
  const date = Number.isNaN(when.getTime()) ? "" : new Intl.DateTimeFormat(LOCALE[language], { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(when);
  const subject = clean(copy.subject(who, workspace), 200);
  const intro = copy.intro(who, workspace);
  const text = [intro, "", copy.how, date ? copy.until(date) : "", "", `${copy.button}: ${input.inviteUrl}`, "", copy.footer].filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
  const p = (value: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(value)}</p>`;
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
              <td style="padding:32px;">
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#315f4a;font-weight:700;">${escapeHtml(copy.eyebrow)}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(subject)}</h1>
                ${p(intro)}
                ${p(copy.how)}
                ${date ? p(copy.until(date)) : ""}
                <a href="${escapeHtml(input.inviteUrl)}" style="display:inline-block;background:#315f4a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px;">${escapeHtml(copy.button)}</a>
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
