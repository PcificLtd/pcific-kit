/**
 * Ready email layouts a shop sends its own customers, in its own name and
 * colours. The HTML is plain tables and inline styles, so it looks the same
 * in Gmail, Outlook and Apple Mail. The shop's system fills in the
 * {{placeholders}} and sends it; PCIFIC sends nothing.
 */

import { readableOn } from "./theme";

export const EMAILS = [
  { id: "claim-photos", name: "Claim photos", subject: "Photos for your claim {{claim_reference}}", heading: "Take photos for your claim", body: "Hi {{customer_name}}, please take photos for claim {{claim_reference}} with our phone camera. Scan the code with your phone, or open the link on it.", link: "capture_url", action: "Open the camera on this phone" },
  { id: "photos-verified", name: "Photos received", subject: "Your photos for {{claim_reference}} arrived", heading: "Your photos arrived", body: "Hi {{customer_name}}, we received {{photo_count}} photos. Your PixelTrace code is {{pixel_trace_code}}. PixelTrace checks submitted evidence; it cannot prove where a photo came from.", link: "certificate_url", action: "View the photo record" },
  { id: "listing-live", name: "Listing live", subject: "Your listing is live: {{listing_title}}", heading: "Your listing is live", body: "Hi {{customer_name}}, your listing {{listing_title}} is live. Safeguard score: {{safeguard_score}}/10. These checks are advice, not a guarantee.", link: "listing_url", action: "View your listing" },
  { id: "listing-needs-work", name: "Listing needs details", subject: "Add a few details to {{listing_title}}", heading: "Add a few details first", body: "Hi {{customer_name}}, your listing is saved. Add these details before you publish it: {{fixes}}.", link: "edit_url", action: "Edit your listing" },
  { id: "buyer-answer", name: "Buyer answer", subject: "Your question about {{listing_title}}", heading: "Your question was answered", body: "Your question: {{question}}. Answer: {{answer}}. AI answers can make mistakes. Contact the shop if anything is unclear.", link: "listing_url", action: "Back to the listing" },
] as const;

export type Email = (typeof EMAILS)[number];

export type EmailBrand = { name: string; logo: string; accent: string };

/** What the preview shows in place of each placeholder. Copied HTML keeps the placeholders. */
export const SAMPLE_VALUES = {
  customer_name: "Sam",
  claim_reference: "CLM-20481",
  photo_count: "3",
  pixel_trace_code: "PCF-IMG-7Q4KXD-28MRTA",
  listing_title: "Rolex Explorer II 226570",
  safeguard_score: "9",
  fixes: "the service history and whether every bracelet link is included",
  question: "Can I return it if it doesn't fit?",
  answer: "Yes, within 30 days of delivery, unworn and in its original box.",
} satisfies Record<string, string>;

export const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

/** The email's HTML. With sample values, its placeholders are filled for the preview, and the QR is a real one. */
export function renderEmail(email: Email, brand: EmailBrand, sample?: { values: Record<string, string>; qr: string }) {
  if (!/^#[0-9a-f]{6}$/i.test(brand.accent)) throw new Error("The email accent colour is invalid. Use a six-digit colour such as #3659b8.");

  if (brand.logo && !/^https:\/\/[^\s]+$/i.test(brand.logo)) throw new Error("The email logo address is invalid. Use an https link to your logo, or leave it empty.");

  const name = escapeHtml(brand.name || "Your shop");
  const fill = (text: string) => (sample ? text.replace(/{{([a-z_]+)}}/g, (whole, key: string) => Object.entries(sample.values).find(([field]) => field === key)?.[1] ?? whole) : text);
  const onAccent = readableOn(brand.accent);
  const header = brand.logo ? `<img src="${escapeHtml(brand.logo)}" height="32" alt="${name}" style="display:block;height:32px;width:auto;border:0">` : `<span style="font-size:18px;font-weight:700;letter-spacing:-0.01em;color:#141412">${name}</span>`;

  const qr = email.id === "claim-photos"
    ? `<tr><td align="center" style="padding:8px 0 24px"><table role="presentation" cellpadding="0" cellspacing="0" style="background:#f4f3ef;border-radius:16px"><tr><td align="center" style="padding:16px"><img src="${sample ? sample.qr : "{{qr_image_url}}"}" width="168" height="168" alt="Scan to open the phone camera" style="display:block;border:0;border-radius:6px;background:#fff"><p style="margin:10px 0 0;font-size:13px;color:#5f5e59">Scan with your phone's camera</p></td></tr></table></td></tr>`
    : "";

  const link = sample ? "#" : `{{${email.link}}}`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(fill(email.subject))}</title></head><body style="margin:0;padding:0;background:#f4f3ef;font-family:${FONT};color:#141412">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3ef"><tr><td align="center" style="padding:40px 16px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden">`
    + `<tr><td style="height:4px;background:${brand.accent};font-size:0;line-height:0">&nbsp;</td></tr>`
    + `<tr><td style="padding:28px 36px 0">${header}</td></tr>`
    + `<tr><td style="padding:28px 36px 0"><h1 style="margin:0;font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-0.02em;color:#141412">${escapeHtml(fill(email.heading))}</h1></td></tr>`
    + `<tr><td style="padding:14px 36px 24px;font-size:16px;line-height:1.6;color:#46453f">${escapeHtml(fill(email.body))}</td></tr>`
    + qr
    + `<tr><td style="padding:0 36px 36px"><a href="${link}" style="display:inline-block;padding:14px 24px;border-radius:999px;background:${brand.accent};color:${onAccent};font-size:15px;font-weight:700;text-decoration:none">${escapeHtml(email.action)}</a></td></tr>`
    + `</table>`
    + `<p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#8a8983;max-width:560px">Sent by ${name}. You are getting this because of your account with ${name}.</p>`
    + `</td></tr></table></body></html>`;
}
