// The e-mails to the OWNER of a workspace about pay as you go (AI credits, plano-creditos-ia.md, phase 6). Four kinds, each sent once:
// started (the plan credits ran out and AI keeps working as extra usage), cap80 (80% of the monthly limit), cap100 (the limit was reached) and
// failed (a charge could not be paid, so the extra is paused). Pure helpers with no Deno or network access, so they can be unit-tested in Node.
// The language is the one of the owner's profile; no chosen language = English. E-mail clients cannot read CSS variables, so the colours are written out.

import { HEADER_URL, languageOf, type Language } from "./email.ts";

export type ExtraKind = "started" | "cap80" | "cap100" | "failed";

export interface ExtraInput {
  kind: ExtraKind;
  workspaceName: string;
  usedCents: number;      // extra used in the period, in cents of a dollar
  capUsd: number | null;  // monthly limit in dollars; null = no limit
  amountCents: number | null; // the charge that failed (kind "failed")
  priceCents: number;     // price of 1 million credits, in cents
  periodEnd: string;      // ISO date of the renewal
  language?: unknown;
  appUrl: string;         // the address of the app, with a final slash
}

export interface ExtraEmail { subject: string; text: string; html: string }

const LOCALE: Record<Language, string> = { en: "en-US", pt: "pt-BR", es: "es-ES" };
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const oneLine = (value: unknown, max: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function money(cents: number, language: Language): string {
  const value = (Number(cents) || 0) / 100;
  try { return new Intl.NumberFormat(LOCALE[language], { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value); }
  catch { return `US$ ${value}`; }
}

function renewalDate(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(LOCALE[language], { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

interface Copy {
  eyebrow: string;
  button: string;
  footer: string;
  subject: Record<ExtraKind, (workspace: string) => string>;
  heading: Record<ExtraKind, (workspace: string) => string>;
  body: Record<ExtraKind, (v: { used: string; cap: string | null; amount: string; price: string; date: string }) => string>;
  note: Record<ExtraKind, string>;
}

const COPY: Record<Language, Copy> = {
  en: {
    eyebrow: "Pay as you go",
    button: "Open My Plan",
    footer: "Automated message sent by Nellio. Please do not reply to this e-mail.",
    subject: {
      started: () => "Extra AI usage has started",
      cap80: () => "Your extra AI usage is at 80% of its limit",
      cap100: () => "Your extra AI usage limit was reached",
      failed: () => "We could not charge your extra AI usage",
    },
    heading: {
      started: (w) => `${w} is now using extra AI credits`,
      cap80: (w) => `${w} has used 80% of its extra AI usage limit`,
      cap100: (w) => `${w} reached its extra AI usage limit`,
      failed: (w) => `Payment needed for extra AI usage in ${w}`,
    },
    body: {
      started: (v) => `The AI credits of your plan for this period are used up, so AI keeps working as extra usage. It costs ${v.price} per 1 million credits and is charged separately from your plan. ${v.cap ? `Your monthly limit is ${v.cap}.` : "You chose no limit."}`,
      cap80: (v) => `You have used ${v.used} of your ${v.cap} monthly limit for extra usage. When the limit is reached, new AI uses pause until you raise it${v.date ? ` or the period renews on ${v.date}` : ""}. What already started finishes.`,
      cap100: (v) => `You have used ${v.used}, your whole monthly limit for extra usage. New AI uses are paused until you raise the limit${v.date ? ` or the period renews on ${v.date}` : ""}. What already started finishes.`,
      failed: (v) => `We tried to charge ${v.amount} for extra AI usage and the payment did not go through. Extra usage is paused until it is paid. Update your card if needed, then pay now in My Plan.`,
    },
    note: {
      started: "You can see the usage, change the limit or turn extra usage off in My Plan.",
      cap80: "You can raise the limit in My Plan.",
      cap100: "You can raise the limit in My Plan.",
      failed: "Nothing else is charged while the extra is paused.",
    },
  },
  pt: {
    eyebrow: "Pagar conforme o uso",
    button: "Abrir Meu plano",
    footer: "Mensagem automática enviada pelo Nellio. Por favor, não responda a este e-mail.",
    subject: {
      started: () => "O uso extra de IA começou",
      cap80: () => "Seu uso extra de IA chegou a 80% do limite",
      cap100: () => "O limite do seu uso extra de IA foi atingido",
      failed: () => "Não conseguimos cobrar seu uso extra de IA",
    },
    heading: {
      started: (w) => `${w} está usando créditos extras de IA`,
      cap80: (w) => `${w} usou 80% do limite de uso extra de IA`,
      cap100: (w) => `${w} atingiu o limite de uso extra de IA`,
      failed: (w) => `Pagamento necessário pelo uso extra de IA em ${w}`,
    },
    body: {
      started: (v) => `Os créditos de IA do seu plano neste período acabaram, por isso a IA continua funcionando como uso extra. Ele custa ${v.price} por 1 milhão de créditos e é cobrado separadamente do plano. ${v.cap ? `Seu limite mensal é ${v.cap}.` : "Você escolheu não ter limite."}`,
      cap80: (v) => `Você usou ${v.used} do seu limite mensal de ${v.cap} para uso extra. Quando o limite for atingido, os novos usos de IA pausam até você aumentá-lo${v.date ? ` ou o período renovar em ${v.date}` : ""}. O que já começou termina.`,
      cap100: (v) => `Você usou ${v.used}, todo o seu limite mensal de uso extra. Os novos usos de IA estão pausados até você aumentar o limite${v.date ? ` ou o período renovar em ${v.date}` : ""}. O que já começou termina.`,
      failed: (v) => `Tentamos cobrar ${v.amount} pelo uso extra de IA e o pagamento não foi concluído. O uso extra está pausado até ser pago. Atualize seu cartão, se precisar, e pague agora em Meu plano.`,
    },
    note: {
      started: "Você pode ver o uso, alterar o limite ou desligar o uso extra em Meu plano.",
      cap80: "Você pode aumentar o limite em Meu plano.",
      cap100: "Você pode aumentar o limite em Meu plano.",
      failed: "Nada mais é cobrado enquanto o extra estiver pausado.",
    },
  },
  es: {
    eyebrow: "Pago por uso",
    button: "Abrir Mi plan",
    footer: "Mensaje automático enviado por Nellio. Por favor, no respondas a este correo.",
    subject: {
      started: () => "Comenzó el uso extra de IA",
      cap80: () => "Tu uso extra de IA llegó al 80% del límite",
      cap100: () => "Se alcanzó el límite de tu uso extra de IA",
      failed: () => "No pudimos cobrar tu uso extra de IA",
    },
    heading: {
      started: (w) => `${w} está usando créditos extra de IA`,
      cap80: (w) => `${w} usó el 80% de su límite de uso extra de IA`,
      cap100: (w) => `${w} alcanzó su límite de uso extra de IA`,
      failed: (w) => `Pago necesario por el uso extra de IA en ${w}`,
    },
    body: {
      started: (v) => `Los créditos de IA de tu plan en este período se agotaron, por eso la IA sigue funcionando como uso extra. Cuesta ${v.price} por 1 millón de créditos y se cobra aparte del plan. ${v.cap ? `Tu límite mensual es ${v.cap}.` : "Elegiste no tener límite."}`,
      cap80: (v) => `Usaste ${v.used} de tu límite mensual de ${v.cap} para uso extra. Cuando se alcance el límite, los nuevos usos de IA se pausan hasta que lo subas${v.date ? ` o el período se renueve el ${v.date}` : ""}. Lo que ya empezó termina.`,
      cap100: (v) => `Usaste ${v.used}, todo tu límite mensual de uso extra. Los nuevos usos de IA están en pausa hasta que subas el límite${v.date ? ` o el período se renueve el ${v.date}` : ""}. Lo que ya empezó termina.`,
      failed: (v) => `Intentamos cobrar ${v.amount} por el uso extra de IA y el pago no se completó. El uso extra está en pausa hasta que se pague. Actualiza tu tarjeta si hace falta y paga ahora en Mi plan.`,
    },
    note: {
      started: "Puedes ver el uso, cambiar el límite o desactivar el uso extra en Mi plan.",
      cap80: "Puedes subir el límite en Mi plan.",
      cap100: "Puedes subir el límite en Mi plan.",
      failed: "No se cobra nada más mientras el extra esté en pausa.",
    },
  },
};

export function buildExtraEmail(input: ExtraInput): ExtraEmail {
  const language = languageOf(input.language);
  const c = COPY[language];
  const kind: ExtraKind = (["started", "cap80", "cap100", "failed"] as const).includes(input.kind) ? input.kind : "started";
  const workspace = oneLine(input.workspaceName, 80) || "Nellio";
  const values = {
    used: money(Number(input.usedCents) || 0, language),
    cap: input.capUsd != null && Number(input.capUsd) > 0 ? money(Math.round(Number(input.capUsd) * 100), language) : null,
    amount: money(Number(input.amountCents) || 0, language),
    price: money(Number(input.priceCents) || 1000, language),
    date: renewalDate(input.periodEnd, language),
  };
  const heading = c.heading[kind](workspace);
  const body = c.body[kind](values);
  const note = c.note[kind];
  const link = `${input.appUrl.replace(/\/?$/, "/")}#my-plan`;
  const subject = oneLine(c.subject[kind](workspace), 200);
  const text = [heading, "", body, "", note, "", `${c.button}: ${link}`, "", c.footer].join("\n");
  const accent = kind === "failed" || kind === "cap100" ? "#b3382c" : "#936c2e";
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
                <p style="margin:0 0 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${accent};font-weight:700;">${escapeHtml(c.eyebrow)}</p>
                <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#17251e;">${escapeHtml(heading)}</h1>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(body)}</p>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#34463a;">${escapeHtml(note)}</p>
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
