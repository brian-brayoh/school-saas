/**
 * SMS text helpers: segment counting (what the network bills) and templates.
 *
 * GSM-7 (plain Latin text): 160 characters in one SMS, 153 per part when longer.
 * Anything outside GSM-7 (emoji, curly quotes, many accented letters) switches the
 * whole message to UCS-2: 70 characters, 67 per part. So one emoji can triple the cost.
 */

const GSM7 =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXT = "^{}\\[~]|€"; // count as two characters
const gsmSet = new Set(GSM7);
const extSet = new Set(GSM7_EXT);

/** Replace characters that would force UCS-2 with plain equivalents where we safely can. */
export function plainify(text: string): string {
  return text
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/ /g, " ");
}

export function smsInfo(text: string): { encoding: "GSM-7" | "UCS-2"; length: number; segments: number; perSegment: number } {
  let gsmLen = 0;
  let gsm = true;
  for (const ch of text) {
    if (gsmSet.has(ch)) gsmLen += 1;
    else if (extSet.has(ch)) gsmLen += 2;
    else { gsm = false; break; }
  }
  if (gsm) {
    const segments = gsmLen <= 160 ? 1 : Math.ceil(gsmLen / 153);
    return { encoding: "GSM-7", length: gsmLen, segments: Math.max(1, segments), perSegment: gsmLen <= 160 ? 160 : 153 };
  }
  const len = [...text].reduce((n, ch) => n + (ch.codePointAt(0)! > 0xffff ? 2 : 1), 0); // UTF-16 units
  const segments = len <= 70 ? 1 : Math.ceil(len / 67);
  return { encoding: "UCS-2", length: len, segments: Math.max(1, segments), perSegment: len <= 70 ? 70 : 67 };
}

export const PLACEHOLDERS = {
  school: "Your institution's name",
  parent: "Parent's first name",
  student: "Student's full name",
  first: "Student's first name",
  adm: "Admission number (the M-Pesa account number)",
  class: "Class and stream",
  balance: "Fees balance, e.g. 12,500",
  paybill: "Your M-Pesa paybill number",
  date: "The date you type in the form",
  amount: "Amount just paid (payment confirmations)",
  receipt: "Receipt number (payment confirmations)",
} as const;
export type Placeholder = keyof typeof PLACEHOLDERS;

export const DEFAULT_TEMPLATES = {
  payment_received: "{school}: Received KES {amount} for {first} ({adm}). Receipt {receipt}. Fees balance KES {balance}. Thank you.",
  balance_reminder: "Dear {parent}, {first} ({adm}) closes on {date}. Fees balance: KES {balance}. Pay via Paybill {paybill}, Account {adm}. {school}",
} as const;
export type TemplateKey = keyof typeof DEFAULT_TEMPLATES;

/** Fill {placeholders}. Unknown ones are left as typed so the preview shows the mistake. */
export function fill(template: string, values: Partial<Record<Placeholder, string>>): string {
  return plainify(template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values && values[k as Placeholder] !== undefined ? values[k as Placeholder]! : m)))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function unknownPlaceholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !(k in PLACEHOLDERS)))];
}

/** "12,500" for 1250000 cents (no "KES", no decimals for whole shillings). */
export function shillings(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = abs % 100n;
  return (neg ? "-" : "") + (frac === 0n ? whole : `${whole}.${frac.toString().padStart(2, "0")}`);
}

export function firstName(full: string | null | undefined): string {
  return (full ?? "").trim().split(/\s+/)[0] || "Parent";
}
