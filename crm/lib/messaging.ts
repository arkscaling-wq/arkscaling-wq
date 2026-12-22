import { allow, one, q } from "./db";
import { notify } from "./alerts";
import { moveDeal } from "./contacts";
import { sendEmail, sendSms } from "./providers";
import { nextMarketingTime } from "./time";
import type { Business, Channel, Contact, Message } from "./types";

const STOP = /^(stop|stopall|stop all|unsubscribe|cancel|end|quit|revoke|opt ?out|remove me)[.!]*$/i;
const STOP_PHRASE = /\b(stop (texting|messaging|contacting|emailing)|(don'?t|do not) (text|message|contact|email) me|take me off|remove me from|unsubscribe me)\b/i;
const START = /^(start|unstop|subscribe)[.!]*$/i;
export const isOptOut = (s: string) => STOP.test(s.trim()) || STOP_PHRASE.test(s);

export type Outgoing = {
  channel: Channel; body: string; subject?: string; author: "ai" | "staff" | "automation" | "campaign";
  /** Promotional. Needs written consent and only goes out 9am-8pm. */
  marketing?: boolean; dedupeKey?: string; scripted?: boolean; draft?: boolean;
};

/** Why a message must not be sent, or null if it may be. */
export async function blockReason(biz: Business, c: Contact, m: Pick<Outgoing, "channel" | "marketing">, now = new Date()): Promise<string | null> {
  if (m.channel === "voice") return "Phone calls are handled by the voice agent.";
  if (m.channel === "social") return "Instagram and Facebook messaging is not connected yet.";
  if (m.channel === "web") return m.marketing ? "Promotions can't be sent through website chat." : null;
  if (c.opted_out_at) return "This customer asked not to be contacted.";
  if (m.channel === "sms") {
    if (!c.phone) return "No mobile number on file.";
    if (!c.sms_consent) {
      if (m.marketing) return "No consent to marketing texts on file.";
      const wrote = await one("select 1 from messages where contact_id=$1 and channel='sms' and direction='in' limit 1", [c.id]);
      if (!wrote) return "No consent to texts on file, and they haven't texted you first.";
    }
  } else {
    if (!c.email) return "No email address on file.";
    if (m.marketing && !c.email_consent) return "No consent to marketing emails on file.";
  }
  if (m.marketing && nextMarketingTime(now, biz.timezone) > now) return "Outside marketing hours (9am to 8pm).";
  return null;
}

/** The only way anything leaves the building. Consent, quiet hours and duplicate checks live here and nowhere else. */
export async function send(biz: Business, contactId: number, m: Outgoing): Promise<Message> {
  const c = (await one<Contact>("select * from contacts where business_id=$1 and id=$2", [biz.id, contactId]))!;
  let body = m.body.trim();
  if (m.marketing && m.channel === "sms" && !/\bstop\b/i.test(body)) body += " Reply STOP to opt out.";
  if (m.marketing && m.channel === "email") body += `\n\n${biz.name}${biz.address ? `, ${biz.address}` : ""}\nReply "unsubscribe" and we won't email you again.`;
  const blocked = m.draft ? null : await blockReason(biz, c, m);
  const row = await one<Message>(
    `insert into messages(business_id,contact_id,channel,direction,author,subject,body,marketing,status,error,dedupe_key,scripted)
     values ($1,$2,$3,'out',$4,$5,$6,$7,$8,$9,$10,$11) on conflict (dedupe_key) do nothing returning *`,
    [biz.id, c.id, m.channel, m.author, m.subject ?? null, body, !!m.marketing, m.draft ? "draft" : blocked ? "blocked" : "sending", blocked, m.dedupeKey ?? null, !!m.scripted]);
  if (!row) return (await one<Message>("select * from messages where dedupe_key=$1", [m.dedupeKey]))!;
  if (m.draft || blocked) return row;
  return deliver(biz, c, row);
}

async function deliver(biz: Business, c: Contact, row: Message & { marketing?: boolean }): Promise<Message> {
  const r = row.channel === "sms" ? await sendSms(biz.sms_number, c.phone!, row.body)
    : row.channel === "email" ? await sendEmail(biz.mail_from, biz.name, c.email!, row.subject || `A message from ${biz.name}`, row.body, !!row.marketing)
    : { status: "sent" as const, id: undefined, error: undefined };
  const out = await one<Message>("update messages set status=$2, external_id=$3, error=$4 where id=$1 returning *", [row.id, r.status, r.id ?? null, r.error ?? null]);
  if (r.status === "failed") await notify(biz, { kind: "delivery", title: `Message to ${c.name || c.phone || c.email} failed`, body: r.error ?? "", href: `/app/inbox?c=${c.id}` });
  return out!;
}

/** Staff approves an AI draft. The claim makes a double-tap send once. */
export async function sendDraft(biz: Business, id: number, body: string) {
  const m = await one<Message>("update messages set status='sending', body=$3, created_at=now() where id=$1 and business_id=$2 and status='draft' returning *", [id, biz.id, body]);
  if (!m) return;
  const c = (await one<Contact>("select * from contacts where id=$1", [m.contact_id]))!;
  const blocked = await blockReason(biz, c, { channel: m.channel });
  if (blocked) { await q("update messages set status='blocked', error=$2 where id=$1", [id, blocked]); return; }
  await deliver(biz, c, m);
}

export async function optOut(biz: Business, contactId: number, how: string) {
  await q("update contacts set opted_out_at=now(), sms_consent=false, email_consent=false, consent_note=$3 where id=$1 and business_id=$2",
    [contactId, biz.id, `Opted out: ${how}`]);
  await q("update jobs set status='skipped', note='Customer opted out' where business_id=$1 and status='queued' and (payload->>'contactId')::int=$2", [biz.id, contactId]);
}

/** Records something a customer said. Returns true when the assistant should answer. */
export async function receive(biz: Business, c: Contact, m: { channel: Channel; body: string; subject?: string; externalId?: string }): Promise<boolean> {
  const body = m.body.trim().slice(0, 8000);
  if (!body) return false;
  const row = await one(
    `insert into messages(business_id,contact_id,channel,direction,author,subject,body,external_id) values ($1,$2,$3,'in','contact',$4,$5,$6)
     on conflict (external_id) where external_id is not null do nothing returning id`,
    [biz.id, c.id, m.channel, m.subject ?? null, body, m.externalId ?? null]);
  if (!row) return false; // The provider delivered the same message twice.
  await q("update contacts set unread=true where id=$1", [c.id]);
  await q("delete from messages where contact_id=$1 and status='draft'", [c.id]);
  await q(`update campaign_recipients set replied_at=now() where contact_id=$1 and replied_at is null and sent_at > now() - interval '14 days'`, [c.id]);
  await moveDeal(biz.id, c.id, "talking", ["new"]);
  if (m.channel !== "voice" && isOptOut(body)) { await optOut(biz, c.id, `wrote "${body.slice(0, 80)}" by ${m.channel}`); return false; }
  if (m.channel === "sms" && START.test(body)) {
    await q("update contacts set opted_out_at=null, sms_consent=true, consent_note='Texted START' where id=$1", [c.id]);
    return false;
  }
  if (c.ai_paused || biz.ai_mode === "off" || m.channel === "voice") return false;
  // A runaway sender (or another bot) can't rack up unlimited AI replies.
  if (!(await allow(`ai:${c.id}`, 40, 60))) return false;
  return true;
}
