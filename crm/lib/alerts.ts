import { one } from "./db";
import { connected, sendEmail, sendSms } from "./providers";
import type { Business } from "./types";
import { appUrl } from "./util";

export type AlertInput = { kind: "overdue" | "needs_you" | "low_stock" | "delivery" | "booking"; title: string; body?: string; href?: string; dedupeKey?: string };

/** Shows in the app straight away. The ones that need the owner also go to their phone or inbox. */
export async function notify(biz: Business, a: AlertInput) {
  const row = await one(
    "insert into alerts(business_id,kind,title,body,href,dedupe_key) values ($1,$2,$3,$4,$5,$6) on conflict (dedupe_key) do nothing returning id",
    [biz.id, a.kind, a.title, a.body ?? "", a.href ?? null, a.dedupeKey ?? null]);
  if (!row || a.kind === "booking" || a.kind === "delivery") return;
  // Kept free of customer detail: owner alerts travel over plain text messages.
  const text = `${biz.name}: ${a.kind === "overdue" ? "an invoice is overdue" : a.kind === "needs_you" ? "a customer needs a person" : a.title}. ${appUrl()}${a.href ?? "/app"}`;
  if (biz.alert_phone && connected.sms()) await sendSms(biz.sms_number, biz.alert_phone, text);
  else if (biz.alert_email) await sendEmail(biz.mail_from, biz.name, biz.alert_email, `${biz.name}: something needs you`, text);
}
