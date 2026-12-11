// E-mails about an ACCOUNT scheduled for deletion (plano-exclusao-agendada.md, stage 3): when it is scheduled, a new restore link asked for on
// the sign-in screen, the reminder 3 days before the final deletion, and the confirmation that it was restored. The same file lives in
// delete-account, account-restore and billing-reconcile and must stay identical (a test checks it).
// A failed e-mail NEVER blocks or undoes anything: every error is caught here and the caller goes on. The builder is pure (no Deno, no network)
// so it can be unit-tested in Node. E-mail clients cannot read CSS variables, so colours are written out.

export type AccountEmailKind = "scheduled" | "link" | "reminder" | "restored";
type Language = "en" | "pt" | "es";

export interface AccountEmailInput {
  kind: AccountEmailKind;
  language?: unknown; // profiles.ui_language ('en', 'pt-BR', 'es'); anything else = English
  deleteAfter: string; // ISO date of the final deletion
  actionUrl: string; // the restore link (scheduled, link, reminder) or the sign-in page (restored)
  notices?: AccountEmailNotices; // restored only
}
/** Workspace names the owner must be told about when the account is restored. */
export interface AccountEmailNotices {
  planEnded?: string[]; // its paid plan ended during the 30 days: it is on Free now, so the team cannot work in it until a new subscription
  planChangeCancelled?: string[]; // its scheduled change to Business was cancelled by the deletion: it renews on the current plan
}
export interface AccountEmail { subject: string; text: string; html: string }

const LOCALE: Record<Language, string> = { en: "en-US", pt: "pt-BR", es: "es-ES" };

export function accountEmailLanguage(value: unknown): Language {
  if (value === "pt-BR" || value === "pt") return "pt";
  return value === "es" ? "es" : "en";
}

const COPY: Record<Language, {
  htmlLang: string;
  subject: (kind: AccountEmailKind, date: string) => string;
  eyebrow: (kind: AccountEmailKind) => string;
  lines: (kind: AccountEmailKind, date: string) => string[];
  restoredFirst: (teamCanWork: boolean) => string;
  planEnded: (list: string) => string;
  planChangeCancelled: (list: string) => string;
  button: (kind: AccountEmailKind) => string;
  footer: string;
}> = {
  en: {
    htmlLang: "en",
    subject: (kind, date) => kind === "restored" ? "Your Nellio account was restored" : kind === "reminder" ? `Your Nellio account will be deleted on ${date}` : "Your Nellio account is scheduled for deletion",
    eyebrow: (kind) => kind === "restored" ? "Account restored" : kind === "reminder" ? "Last reminder" : "Account deletion",
    lines: (kind, date) => kind === "restored" ? [
      "",
      "Interviews that were cancelled stay cancelled: schedule them again if you need them. If a subscription had stopped renewing, check it in My Plan.",
      "If it was not you, change your password now.",
    ] : [
      kind === "reminder"
        ? `Your Nellio account will be permanently deleted on ${date}, with every workspace you own, its jobs, candidates, resumes and interviews.`
        : `Your Nellio account is scheduled for deletion. It will be permanently deleted on ${date}, with every workspace you own, its jobs, candidates, resumes and interviews.`,
      "Until then you cannot sign in, your workspaces are frozen (their jobs no longer take applications and their interviews were cancelled) and their subscriptions will not renew.",
      "Changed your mind, or it was not you? Restore the account with the button below before that date. The link works once.",
    ],
    restoredFirst: (teamCanWork) => teamCanWork
      ? "Your Nellio account was restored. Your workspaces, jobs and candidates are back as they were, and your team can work in them again."
      : "Your Nellio account was restored. Your workspaces, jobs and candidates are back as they were.",
    planEnded: (list) => `The paid plan ended during the deletion period in: ${list}. Without a paid plan your team cannot work there: subscribe again in My Plan.`,
    planChangeCancelled: (list) => `The change to the Business plan that was scheduled was cancelled with the deletion in: ${list}. The renewal stays on the current plan; schedule the change again in My Plan if you still want it.`,
    button: (kind) => kind === "restored" ? "Sign in" : "Restore my account",
    footer: "Automated message sent by Nellio about your account. Please do not reply to this e-mail.",
  },
  pt: {
    htmlLang: "pt-BR",
    subject: (kind, date) => kind === "restored" ? "Sua conta Nellio foi restaurada" : kind === "reminder" ? `Sua conta Nellio será excluída em ${date}` : "Sua conta Nellio está agendada para exclusão",
    eyebrow: (kind) => kind === "restored" ? "Conta restaurada" : kind === "reminder" ? "Último lembrete" : "Exclusão de conta",
    lines: (kind, date) => kind === "restored" ? [
      "",
      "As entrevistas que foram canceladas continuam canceladas: agende de novo se precisar. Se alguma assinatura tinha parado de renovar, confira em Meu plano.",
      "Se não foi você, troque a sua senha agora.",
    ] : [
      kind === "reminder"
        ? `Sua conta Nellio será excluída definitivamente em ${date}, com todos os workspaces que você possui, as vagas, candidatos, currículos e entrevistas.`
        : `Sua conta Nellio está agendada para exclusão. Ela será excluída definitivamente em ${date}, com todos os workspaces que você possui, as vagas, candidatos, currículos e entrevistas.`,
      "Até lá você não consegue entrar, seus workspaces ficam congelados (as vagas não recebem mais candidaturas e as entrevistas foram canceladas) e as assinaturas não serão renovadas.",
      "Mudou de ideia, ou não foi você? Restaure a conta pelo botão abaixo antes dessa data. O link funciona uma vez.",
    ],
    restoredFirst: (teamCanWork) => teamCanWork
      ? "Sua conta Nellio foi restaurada. Seus workspaces, vagas e candidatos voltaram como estavam, e a sua equipe pode trabalhar neles de novo."
      : "Sua conta Nellio foi restaurada. Seus workspaces, vagas e candidatos voltaram como estavam.",
    planEnded: (list) => `O plano pago terminou durante o período de exclusão em: ${list}. Sem plano pago a sua equipe não consegue trabalhar ali: assine de novo em Meu plano.`,
    planChangeCancelled: (list) => `A mudança agendada para o plano Business foi cancelada com a exclusão em: ${list}. A renovação continua no plano atual; agende a mudança de novo em Meu plano se ainda quiser.`,
    button: (kind) => kind === "restored" ? "Entrar" : "Restaurar minha conta",
    footer: "Mensagem automática enviada pela Nellio sobre a sua conta. Não responda a este e-mail.",
  },
  es: {
    htmlLang: "es",
    subject: (kind, date) => kind === "restored" ? "Su cuenta de Nellio fue restaurada" : kind === "reminder" ? `Su cuenta de Nellio se eliminará el ${date}` : "Su cuenta de Nellio está programada para eliminarse",
    eyebrow: (kind) => kind === "restored" ? "Cuenta restaurada" : kind === "reminder" ? "Último recordatorio" : "Eliminación de la cuenta",
    lines: (kind, date) => kind === "restored" ? [
      "",
      "Las entrevistas que se cancelaron siguen canceladas: prográmelas de nuevo si las necesita. Si alguna suscripción había dejado de renovarse, revísela en Mi plan.",
      "Si no fue usted, cambie su contraseña ahora.",
    ] : [
      kind === "reminder"
        ? `Su cuenta de Nellio se eliminará definitivamente el ${date}, con todos los espacios de trabajo que posee, sus vacantes, candidatos, currículos y entrevistas.`
        : `Su cuenta de Nellio está programada para eliminarse. Se eliminará definitivamente el ${date}, con todos los espacios de trabajo que posee, sus vacantes, candidatos, currículos y entrevistas.`,
      "Hasta entonces no puede iniciar sesión, sus espacios de trabajo quedan congelados (sus vacantes ya no reciben postulaciones y sus entrevistas fueron canceladas) y sus suscripciones no se renovarán.",
      "¿Cambió de opinión, o no fue usted? Restaure la cuenta con el botón de abajo antes de esa fecha. El enlace funciona una vez.",
    ],
    restoredFirst: (teamCanWork) => teamCanWork
      ? "Su cuenta de Nellio fue restaurada. Sus espacios de trabajo, vacantes y candidatos volvieron como estaban, y su equipo puede trabajar en ellos de nuevo."
      : "Su cuenta de Nellio fue restaurada. Sus espacios de trabajo, vacantes y candidatos volvieron como estaban.",
    planEnded: (list) => `El plan de pago terminó durante el período de eliminación en: ${list}. Sin un plan de pago su equipo no puede trabajar allí: vuelva a suscribirse en Mi plan.`,
    planChangeCancelled: (list) => `El cambio programado al plan Business se canceló con la eliminación en: ${list}. La renovación sigue en el plan actual; vuelva a programar el cambio en Mi plan si todavía lo quiere.`,
    button: (kind) => kind === "restored" ? "Iniciar sesión" : "Restaurar mi cuenta",
    footer: "Mensaje automático enviado por Nellio sobre su cuenta. No responda a este correo.",
  },
};

const clean = (value: unknown, max: number) => String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildAccountEmail(input: AccountEmailInput): AccountEmail {
  const language = accountEmailLanguage(input.language);
  const copy = COPY[language];
  const when = new Date(input.deleteAfter);
  const date = Number.isNaN(when.getTime()) ? "" : new Intl.DateTimeFormat(LOCALE[language], { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(when);
  const subject = clean(copy.subject(input.kind, date), 200);
  let lines = copy.lines(input.kind, date);
  if (input.kind === "restored") {
    const names = (list: unknown) => (Array.isArray(list) ? list : []).map((name) => clean(name, 120)).filter(Boolean);
    const ended = names(input.notices?.planEnded);
    const changed = names(input.notices?.planChangeCancelled);
    lines = [copy.restoredFirst(!ended.length), ...(ended.length ? [copy.planEnded(ended.join(", "))] : []), ...(changed.length ? [copy.planChangeCancelled(changed.join(", "))] : []), ...lines.slice(1)];
  }
  const button = copy.button(input.kind);
  const text = [...lines.flatMap((line) => [line, ""]), `${button}: ${input.actionUrl}`, "", copy.footer].join("\n");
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
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${input.kind === "restored" ? "#315f4a" : "#b42318"};font-weight:700;">${escapeHtml(copy.eyebrow(input.kind))}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(subject)}</h1>
                ${lines.map((line) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(line)}</p>`).join("\n                ")}
                <a href="${escapeHtml(input.actionUrl)}" style="display:inline-block;margin-top:4px;background:#315f4a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px;">${escapeHtml(button)}</a>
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

export interface AccountEmailEnvironment { resendKey: string; emailFrom: string; appUrl: string }

/** The address of the app's restore screen for a link token (the token stays in the hash, so it never reaches a server log). */
export function restoreUrl(appUrl: string, token: string): string {
  const url = new URL("index.html", appUrl);
  url.hash = `restore-account=${token}`;
  return url.href;
}

/** A new restore link token (64 hex characters) and its SHA-256 hash, the only thing the database keeps. */
export async function newRestoreToken(): Promise<{ token: string; hash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { token, hash: await restoreTokenHash(token) };
}

export async function restoreTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Sends one account e-mail (the language is read from the profile). True only when Resend accepted it; never throws. */
export async function sendAccountEmail(admin: Admin, kind: AccountEmailKind, userId: string, to: string, deleteAfter: string, actionUrl: string, idempotencyKey: string, env: AccountEmailEnvironment, notices?: AccountEmailNotices): Promise<boolean> {
  try {
    if (!env.resendKey) { console.log("Account deletion e-mail skipped: RESEND_API_KEY is not configured."); return false; }
    if (!to) return false;
    const { data: profile } = await admin.from("profiles").select("ui_language").eq("user_id", userId).maybeSingle();
    const mail = buildAccountEmail({ kind, language: profile?.ui_language, deleteAfter, actionUrl, notices });
    const from = env.emailFrom.includes("<") ? env.emailFrom : `Nellio <${env.emailFrom}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) { console.error(`Account deletion e-mail rejected (HTTP ${result.status}).`); return false; }
    return true;
  } catch (error) {
    console.error("Account deletion e-mail failed:", error instanceof Error ? error.name : "unknown error");
    return false;
  }
}
