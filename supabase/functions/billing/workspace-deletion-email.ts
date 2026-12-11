// E-mails about a workspace scheduled for deletion (plano-exclusao-agendada.md): to the owner when it is scheduled and 3 days before the final
// deletion, and to each member when it is scheduled (E1). The same file lives in billing and billing-reconcile and must stay identical (a test checks it).
// A failed e-mail NEVER blocks or undoes the schedule: every error is caught here and the caller goes on. The builder is pure (no Deno, no network)
// so it can be unit-tested in Node. E-mail clients cannot read CSS variables, so colours are written out.

export type DeletionEmailKind = "scheduled_owner" | "scheduled_member" | "reminder_owner";
type Language = "en" | "pt" | "es";

export interface DeletionEmailInput {
  kind: DeletionEmailKind;
  language?: unknown; // profiles.ui_language ('en', 'pt-BR', 'es'); anything else = English
  workspaceName: string;
  deleteAfter: string; // ISO date of the final deletion
  settingsUrl: string; // Settings in the app (where the owner restores it, and where a member can leave it)
}
export interface DeletionEmail { subject: string; text: string; html: string }

const LOCALE: Record<Language, string> = { en: "en-US", pt: "pt-BR", es: "es-ES" };

export function deletionLanguage(value: unknown): Language {
  if (value === "pt-BR" || value === "pt") return "pt";
  return value === "es" ? "es" : "en";
}

const COPY: Record<Language, {
  htmlLang: string;
  subject: (kind: DeletionEmailKind, workspace: string, date: string) => string;
  eyebrow: (kind: DeletionEmailKind) => string;
  lines: (kind: DeletionEmailKind, workspace: string, date: string) => string[];
  button: (kind: DeletionEmailKind) => string;
  footer: string;
}> = {
  en: {
    htmlLang: "en",
    subject: (kind, workspace, date) => kind === "reminder_owner" ? `The workspace ${workspace} will be deleted on ${date}` : `The workspace ${workspace} is scheduled for deletion`,
    eyebrow: (kind) => kind === "reminder_owner" ? "Last reminder" : "Workspace deletion",
    lines: (kind, workspace, date) => kind === "scheduled_member" ? [
      `The owner of the workspace ${workspace} asked to delete it. It will be permanently deleted on ${date}.`,
      "Until then nobody can work in it: its jobs no longer take applications and its interviews were cancelled. If the owner restores it before that date, your access comes back as it was.",
      "You can also leave the workspace now in Settings.",
    ] : [
      kind === "reminder_owner"
        ? `The workspace ${workspace} will be permanently deleted on ${date}, with its jobs, candidates, resumes and interviews.`
        : `You asked to delete the workspace ${workspace}. It will be permanently deleted on ${date}, with its jobs, candidates, resumes and interviews.`,
      "Until then nobody can work in it: its jobs no longer take applications, its interviews were cancelled and its subscription will not renew.",
      "Changed your mind? Restore it in Settings, under Deleted workspaces, before that date. If it was not you, restore it and change your password.",
    ],
    button: (kind) => kind === "scheduled_member" ? "Open Settings" : "Restore in Settings",
    footer: "Automated message sent by Nellio about your workspace. Please do not reply to this e-mail.",
  },
  pt: {
    htmlLang: "pt-BR",
    subject: (kind, workspace, date) => kind === "reminder_owner" ? `O workspace ${workspace} será excluído em ${date}` : `O workspace ${workspace} está agendado para exclusão`,
    eyebrow: (kind) => kind === "reminder_owner" ? "Último lembrete" : "Exclusão de workspace",
    lines: (kind, workspace, date) => kind === "scheduled_member" ? [
      `O dono do workspace ${workspace} pediu para excluí-lo. Ele será excluído definitivamente em ${date}.`,
      "Até lá ninguém trabalha nele: as vagas não recebem mais candidaturas e as entrevistas foram canceladas. Se o dono restaurar antes dessa data, o seu acesso volta como estava.",
      "Você também pode sair do workspace agora, em Configurações.",
    ] : [
      kind === "reminder_owner"
        ? `O workspace ${workspace} será excluído definitivamente em ${date}, com as vagas, candidatos, currículos e entrevistas.`
        : `Você pediu para excluir o workspace ${workspace}. Ele será excluído definitivamente em ${date}, com as vagas, candidatos, currículos e entrevistas.`,
      "Até lá ninguém trabalha nele: as vagas não recebem mais candidaturas, as entrevistas foram canceladas e a assinatura não será renovada.",
      "Mudou de ideia? Restaure em Configurações, em Workspaces excluídos, antes dessa data. Se não foi você, restaure e troque a sua senha.",
    ],
    button: (kind) => kind === "scheduled_member" ? "Abrir Configurações" : "Restaurar em Configurações",
    footer: "Mensagem automática enviada pela Nellio sobre o seu workspace. Não responda a este e-mail.",
  },
  es: {
    htmlLang: "es",
    subject: (kind, workspace, date) => kind === "reminder_owner" ? `El espacio de trabajo ${workspace} se eliminará el ${date}` : `El espacio de trabajo ${workspace} está programado para eliminarse`,
    eyebrow: (kind) => kind === "reminder_owner" ? "Último recordatorio" : "Eliminación del espacio de trabajo",
    lines: (kind, workspace, date) => kind === "scheduled_member" ? [
      `El propietario del espacio de trabajo ${workspace} pidió eliminarlo. Se eliminará definitivamente el ${date}.`,
      "Hasta entonces nadie trabaja en él: sus vacantes ya no reciben postulaciones y sus entrevistas fueron canceladas. Si el propietario lo restaura antes de esa fecha, su acceso vuelve como estaba.",
      "También puede salir del espacio de trabajo ahora, en Configuración.",
    ] : [
      kind === "reminder_owner"
        ? `El espacio de trabajo ${workspace} se eliminará definitivamente el ${date}, con sus vacantes, candidatos, currículos y entrevistas.`
        : `Usted pidió eliminar el espacio de trabajo ${workspace}. Se eliminará definitivamente el ${date}, con sus vacantes, candidatos, currículos y entrevistas.`,
      "Hasta entonces nadie trabaja en él: sus vacantes ya no reciben postulaciones, sus entrevistas fueron canceladas y la suscripción no se renovará.",
      "¿Cambió de opinión? Restáurelo en Configuración, en Espacios de trabajo eliminados, antes de esa fecha. Si no fue usted, restáurelo y cambie su contraseña.",
    ],
    button: (kind) => kind === "scheduled_member" ? "Abrir Configuración" : "Restaurar en Configuración",
    footer: "Mensaje automático enviado por Nellio sobre su espacio de trabajo. No responda a este correo.",
  },
};

const clean = (value: unknown, max: number) => String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function buildDeletionEmail(input: DeletionEmailInput): DeletionEmail {
  const language = deletionLanguage(input.language);
  const copy = COPY[language];
  const when = new Date(input.deleteAfter);
  const date = Number.isNaN(when.getTime()) ? "" : new Intl.DateTimeFormat(LOCALE[language], { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(when);
  const workspace = clean(input.workspaceName, 120) || "Nellio";
  const subject = clean(copy.subject(input.kind, workspace, date), 200);
  const lines = copy.lines(input.kind, workspace, date);
  const button = copy.button(input.kind);
  const text = [...lines.flatMap((line) => [line, ""]), `${button}: ${input.settingsUrl}`, "", copy.footer].join("\n");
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
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#b42318;font-weight:700;">${escapeHtml(copy.eyebrow(input.kind))}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(subject)}</h1>
                ${lines.map((line) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(line)}</p>`).join("\n                ")}
                <a href="${escapeHtml(input.settingsUrl)}" style="display:inline-block;margin-top:4px;background:#315f4a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 20px;border-radius:10px;">${escapeHtml(button)}</a>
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

export interface DeletionEmailEnvironment { resendKey: string; emailFrom: string; appUrl: string }

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Sends one e-mail to one person (their address and language are read here). True only when Resend accepted it; never throws. */
export async function sendDeletionEmail(admin: Admin, kind: DeletionEmailKind, userId: string, workspaceName: string, deleteAfter: string, idempotencyKey: string, env: DeletionEmailEnvironment): Promise<boolean> {
  try {
    if (!env.resendKey) { console.log("Workspace deletion e-mail skipped: RESEND_API_KEY is not configured."); return false; }
    const [person, profile] = await Promise.all([
      admin.auth.admin.getUserById(userId),
      admin.from("profiles").select("ui_language").eq("user_id", userId).maybeSingle(),
    ]);
    const to = person?.data?.user?.email as string | undefined;
    if (!to) return false;
    const settingsUrl = new URL("index.html", env.appUrl);
    settingsUrl.hash = "settings";
    const mail = buildDeletionEmail({ kind, language: profile?.data?.ui_language, workspaceName, deleteAfter, settingsUrl: settingsUrl.href });
    const from = env.emailFrom.includes("<") ? env.emailFrom : `Nellio <${env.emailFrom}>`;
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) { console.error(`Workspace deletion e-mail rejected (HTTP ${result.status}).`); return false; }
    return true;
  } catch (error) {
    console.error("Workspace deletion e-mail failed:", error instanceof Error ? error.name : "unknown error");
    return false;
  }
}
