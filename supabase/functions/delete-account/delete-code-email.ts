// E-mail with the code that confirms an account deletion (owner decision, 2026-12-11: the same way for every account). Written in the
// language of the person (profiles.ui_language; empty = English). The builder is pure (no Deno, no network) so it can be unit-tested in
// Node. E-mail clients cannot read CSS variables, so colours are written out. The code is never logged.

type Language = "en" | "pt" | "es";

export interface DeleteCodeEmailInput {
  language?: unknown;
  code: string; // 6 digits
  minutes: number; // how long the code is valid
}

export interface DeleteCodeEmail { subject: string; text: string; html: string }

export function deleteCodeLanguage(value: unknown): Language {
  if (value === "pt-BR" || value === "pt") return "pt";
  return value === "es" ? "es" : "en";
}

const COPY: Record<Language, {
  htmlLang: string;
  subject: string;
  eyebrow: string;
  intro: string;
  valid: (minutes: number) => string;
  warning: string;
  footer: string;
}> = {
  en: {
    htmlLang: "en",
    subject: "Code to delete your Nellio account",
    eyebrow: "Delete account",
    intro: "Someone asked to permanently delete your Nellio account. To confirm, type this code in the window that is open in Nellio:",
    valid: (minutes) => `The code is valid for ${minutes} minutes and can be used once.`,
    warning: "If it was not you, do not share this code with anyone and ignore this e-mail: nothing is deleted without it.",
    footer: "Automated message sent by Nellio; please do not reply.",
  },
  pt: {
    htmlLang: "pt-BR",
    subject: "Código para excluir sua conta Nellio",
    eyebrow: "Excluir conta",
    intro: "Alguém pediu para excluir definitivamente a sua conta Nellio. Para confirmar, digite este código na janela aberta no Nellio:",
    valid: (minutes) => `O código vale por ${minutes} minutos e pode ser usado uma vez.`,
    warning: "Se não foi você, não passe este código para ninguém e ignore este e-mail: nada é excluído sem ele.",
    footer: "Mensagem automática enviada pela Nellio; não responda.",
  },
  es: {
    htmlLang: "es",
    subject: "Código para eliminar su cuenta de Nellio",
    eyebrow: "Eliminar cuenta",
    intro: "Alguien pidió eliminar definitivamente su cuenta de Nellio. Para confirmar, escriba este código en la ventana abierta en Nellio:",
    valid: (minutes) => `El código es válido durante ${minutes} minutos y se puede usar una vez.`,
    warning: "Si no fue usted, no comparta este código con nadie e ignore este correo: no se elimina nada sin él.",
    footer: "Mensaje automático enviado por Nellio; no responda.",
  },
};

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildDeleteCodeEmail(input: DeleteCodeEmailInput): DeleteCodeEmail {
  const copy = COPY[deleteCodeLanguage(input.language)];
  const code = String(input.code).replace(/\D/g, "").slice(0, 6);
  const minutes = Math.max(1, Math.round(Number(input.minutes) || 10));
  const text = [copy.intro, "", code, "", copy.valid(minutes), "", copy.warning, "", copy.footer].join("\n");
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
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#b42318;font-weight:700;">${escapeHtml(copy.eyebrow)}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(copy.subject)}</h1>
                ${p(copy.intro)}
                <p style="margin:0 0 20px;font-size:32px;line-height:1.2;letter-spacing:.3em;font-weight:700;color:#17251e;font-family:Consolas,'Courier New',monospace;">${escapeHtml(code)}</p>
                ${p(copy.valid(minutes))}
                ${p(copy.warning)}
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
  return { subject: copy.subject, text, html };
}
