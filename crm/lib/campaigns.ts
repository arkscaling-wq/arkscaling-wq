import { one, q, tx } from "./db";
import type { Business } from "./types";
import { str, UserError } from "./util";

export type Segment = { kind: "lapsed" | "never_booked" | "big_spenders" | "no_show" | "tag"; days?: number; serviceId?: number; tag?: string; minCents?: number };
export const SEGMENTS: Record<Segment["kind"], string> = {
  lapsed: "Haven't visited in a while", never_booked: "Enquired but never booked", big_spenders: "Best customers, gone quiet", no_show: "Didn't show and never rebooked", tag: "Everyone with a tag",
};
export function cleanSegment(s: any): Segment {
  const kind = Object.hasOwn(SEGMENTS, s?.kind) ? (s.kind as Segment["kind"]) : "lapsed";
  return { kind, days: Math.min(Math.max(Math.round(Number(s?.days)) || 90, 1), 3650), serviceId: Number(s?.serviceId) || undefined, tag: str(s?.tag, 40) || undefined, minCents: Math.min(Math.max(Math.round(Number(s?.minCents)) || 50_000, 0), 1e9) };
}

export type AudienceRow = { id: number; name: string; last_visit_at: Date | null; spent_cents: number; skip: string | null };
/** Who matches, and for each person, why they'd be left out (if they would be). */
export async function audience(biz: Business, seg: Segment, channel: "sms" | "email"): Promise<AudienceRow[]> {
  return q<AudienceRow>(
    `with c as (
       select c.*, coalesce((select sum(total_cents) from invoices i where i.contact_id=c.id and i.status='paid'),0)::int spent_cents
       from contacts c where c.business_id=$1)
     select id, name, last_visit_at, spent_cents,
       case when opted_out_at is not null then 'Opted out'
            when $3='sms' and phone is null then 'No mobile number' when $3='email' and email is null then 'No email'
            when ($3='sms' and not sms_consent) or ($3='email' and not email_consent) then 'No marketing consent'
            when exists(select 1 from appointments a where a.contact_id=c.id and a.status='booked' and a.starts_at>now()) then 'Already booked'
            when exists(select 1 from campaign_recipients r where r.contact_id=c.id and r.sent_at > now()-interval '14 days') then 'Messaged in the last 2 weeks'
       end skip
     from c where case $2
       when 'lapsed' then last_visit_at < now()-make_interval(days=>$4) and ($5::int is null or exists(select 1 from appointments a where a.contact_id=c.id and a.service_id=$5 and a.status='completed'))
       when 'never_booked' then last_visit_at is null and created_at < now()-make_interval(days=>$4) and not exists(select 1 from appointments a where a.contact_id=c.id)
       when 'big_spenders' then spent_cents >= $7 and last_visit_at < now()-make_interval(days=>$4)
       when 'no_show' then (select status from appointments a where a.contact_id=c.id order by starts_at desc limit 1)='no_show'
       when 'tag' then $6::text = any(tags) else false end
     order by spent_cents desc, id limit 5000`,
    [biz.id, seg.kind, channel, seg.days ?? 90, seg.serviceId ?? null, seg.tag ?? null, seg.minCents ?? 50_000]);
}

export async function saveCampaign(biz: Business, o: { name: string; channel: "sms" | "email"; segment: Segment; message: string; by?: string }) {
  if (!o.message.trim()) throw new UserError("Write a message first.");
  return (await one<{ id: number }>("insert into campaigns(business_id,name,channel,segment,message,created_by) values ($1,$2,$3,$4,$5,$6) returning id",
    [biz.id, str(o.name, 120) || SEGMENTS[o.segment.kind], o.channel, JSON.stringify(o.segment), str(o.message, 1200), o.by ?? "staff"]))!.id;
}

/** Spreads sends out at one every four seconds, so replies arrive at a pace people can keep up with. */
export async function launch(biz: Business, id: number): Promise<number> {
  return tx(async () => {
    const cp = await one("update campaigns set status='sent', sent_at=now() where id=$1 and business_id=$2 and status='draft' returning *", [id, biz.id]);
    if (!cp) throw new UserError("This campaign was already sent.");
    const people = (await audience(biz, cp.segment, cp.channel)).filter((p) => !p.skip);
    if (!people.length) throw new UserError("Nobody in this group can be messaged right now.");
    for (const [i, p] of people.entries()) {
      await q("insert into campaign_recipients(campaign_id,contact_id) values ($1,$2)", [id, p.id]);
      await q("insert into jobs(business_id,kind,payload,run_at,dedupe_key) values ($1,'campaign',$2,$3,$4)",
        [biz.id, JSON.stringify({ campaignId: id, contactId: p.id }), new Date(Date.now() + i * 4000), `campaign:${id}:${p.id}`]);
    }
    return people.length;
  });
}
