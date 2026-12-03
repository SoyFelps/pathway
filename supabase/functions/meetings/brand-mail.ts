// Company branding for the e-mails sent to CANDIDATES (pure helpers, no Deno or network access, so they can be unit-tested in Node).
// Owner decision (2026-12-02): every candidate e-mail follows the company: its primary colour on the button and its logo on top
// (no coloured band; without a logo, the company name in text). A job with no company uses the workspace name and the Nellio green.
// E-mail clients cannot read CSS variables, so the colours are written out on purpose.
// THIS FILE IS KEPT IDENTICAL in `interviews` and `applications` (a test checks it); the Witcher keeps its own copy of the colour rules.

export const DEFAULT_BRAND_COLOR = "#1f6b4a";
const MAIL_INK = "#17251e";
const MAIL_PAGE = "#ffffff";

function channelLuminance(hex: string, index: number): number {
  const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}
function luminance(hex: string): number {
  return 0.2126 * channelLuminance(hex, 0) + 0.7152 * channelLuminance(hex, 1) + 0.0722 * channelLuminance(hex, 2);
}
function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
function mix(a: string, b: string, ratio: number): string {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(part(a, i) * ratio + part(b, i) * (1 - ratio)).toString(16).padStart(2, "0")).join("");
}
/** Darkens the colour until it reaches the contrast on a white page (a white or pale brand colour would otherwise be invisible). */
function visibleOnPage(accent: string, min: number): string {
  let color = accent;
  for (let ratio = 1; contrast(color, MAIL_PAGE) < min && ratio > 0;) {
    ratio = Math.max(0, ratio - 0.05);
    color = mix(accent, MAIL_INK, ratio);
  }
  return color;
}

export interface Brand {
  /** The company (or workspace) name, shown in text when there is no logo. */
  name: string;
  /** Public https address of the logo, or null. */
  logoUrl?: string | null;
  /** #rrggbb or empty: the company's primary colour. */
  color?: string | null;
}

export interface MailColors { accent: string; text: string; edge: string; strong: string }

/** accent: the button; text: readable on it; edge: its outline; strong: for small text and links on white. */
export function mailColors(color: unknown): MailColors {
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(color || "")) ? String(color).toLowerCase() : DEFAULT_BRAND_COLOR;
  return { accent, text: luminance(accent) > 0.4 ? MAIL_INK : "#ffffff", edge: visibleOnPage(accent, 2), strong: visibleOnPage(accent, 3) };
}

/** The public address of a company logo in the `company-logos` bucket; null for anything that does not look like one this app uploads. */
export function companyLogoUrl(projectUrl: string, logoPath: unknown): string | null {
  const path = String(logoPath || "");
  if (!projectUrl || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/logo(?:-[0-9a-f-]{36})?\.(?:png|jpe?g|webp)$/i.test(path)) return null;
  return `${projectUrl.replace(/\/$/, "")}/storage/v1/object/public/company-logos/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The top of a candidate e-mail: the logo only (no band). With no logo, or if the client hides images, the company name shows as text. */
export function brandHeaderHtml(brand: Brand): string {
  const name = esc(brand.name || "");
  const logo = brand.logoUrl && /^https:\/\//i.test(brand.logoUrl)
    ? `<img src="${esc(brand.logoUrl)}" alt="${name}" height="44" style="display:block;height:44px;width:auto;max-width:220px;border:0;outline:none;font-size:20px;font-weight:700;color:#17251e;">`
    : `<span style="font-size:20px;font-weight:700;color:#17251e;">${name}</span>`;
  return `<tr>
              <td style="padding:28px 32px 0;">${logo}</td>
            </tr>`;
}
