import { createHmac } from "node:crypto";
import { appUrl, safeEqual } from "./util";

export type SendResult = { status: "sent" | "not_connected" | "failed"; id?: string; error?: string };
const env = process.env;

export const connected = {
  sms: () => !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN),
  email: () => !!env.POSTMARK_TOKEN,
  ai: () => !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN),
  payments: () => !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
  voice: () => !!env.RETELL_API_KEY,
};

export async function sendSms(from: string | null, to: string, body: string): Promise<SendResult> {
  if (!connected.sms() || !from) return { status: "not_connected" };
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: "Basic " + Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64") },
      body: new URLSearchParams({ From: from, To: to, Body: body }),
    });
    const j: any = await r.json().catch(() => ({}));
    return r.ok ? { status: "sent", id: j.sid } : { status: "failed", error: j.message ?? `Twilio returned ${r.status}` };
  } catch (e) { return { status: "failed", error: String((e as Error).message) }; }
}

export async function sendEmail(from: string | null, fromName: string, to: string, subject: string, body: string, unsubscribe = false): Promise<SendResult> {
  if (!connected.email() || !from) return { status: "not_connected" };
  try {
    const r = await fetch("https://api.postmarkapp.com/email", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json", Accept: "application/json", "X-Postmark-Server-Token": env.POSTMARK_TOKEN! },
      body: JSON.stringify({
        From: `"${fromName.replace(/["\r\n]/g, "")}" <${from}>`, To: to, Subject: subject.replace(/[\r\n]+/g, " "), TextBody: body,
        MessageStream: unsubscribe ? env.POSTMARK_MARKETING_STREAM || "broadcast" : "outbound",
      }),
    });
    const j: any = await r.json().catch(() => ({}));
    return r.ok ? { status: "sent", id: j.MessageID } : { status: "failed", error: j.Message ?? `Postmark returned ${r.status}` };
  } catch (e) { return { status: "failed", error: String((e as Error).message) }; }
}

/** https://www.twilio.com/docs/usage/security: HMAC-SHA1 over the URL plus sorted form fields. */
export function twilioSigned(path: string, params: Record<string, string>, signature: string | null) {
  if (!env.TWILIO_AUTH_TOKEN || !signature) return false;
  const data = appUrl() + path + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return safeEqual(createHmac("sha1", env.TWILIO_AUTH_TOKEN).update(data).digest("base64"), signature);
}
/** Header shape `v=<ms timestamp>,d=<hex hmac of body+timestamp>`, valid for five minutes. */
export function retellSigned(body: string, header: string | null, now = Date.now()) {
  const m = /^v=(\d+),d=([0-9a-f]{64})$/i.exec(header ?? "");
  if (!m || !env.RETELL_API_KEY || Math.abs(now - Number(m[1])) > 300_000) return false;
  return safeEqual(createHmac("sha256", env.RETELL_API_KEY).update(body + m[1]).digest("hex"), m[2].toLowerCase());
}
export function stripeSigned(body: string, header: string | null, now = Date.now()) {
  if (!env.STRIPE_WEBHOOK_SECRET || !header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  if (!t || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const want = createHmac("sha256", env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest("hex");
  return parts.some(([k, v]) => k === "v1" && safeEqual(v, want));
}

export async function stripeCheckout(account: string, inv: { id: number; token: string; number: number; total_cents: number }, bizName: string) {
  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Stripe-Account": account },
    body: new URLSearchParams({
      mode: "payment", "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(inv.total_cents),
      "line_items[0][price_data][product_data][name]": `${bizName} invoice ${inv.number}`,
      "metadata[invoice_token]": inv.token,
      success_url: `${appUrl()}/i/${inv.token}?paid=1`, cancel_url: `${appUrl()}/i/${inv.token}`,
    }),
  });
  const j: any = await r.json();
  if (!r.ok) throw new Error(j.error?.message ?? "Stripe error");
  return j.url as string;
}
