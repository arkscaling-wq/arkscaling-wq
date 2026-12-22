import { one, q } from "./db";
import type { Business } from "./types";
import { addDays, localDay, toInstant } from "./time";

/** Local-day range, end exclusive. */
export function lastDays(biz: Business, n: number) {
  const end = addDays(localDay(new Date(), biz.timezone), 1);
  return { fromDay: addDays(end, -n), toDay: end, from: toInstant(addDays(end, -n), 0, biz.timezone), to: toInstant(end, 0, biz.timezone) };
}
export function between(biz: Business, fromDay: string, toDayInclusive: string) {
  const toDay = addDays(toDayInclusive, 1);
  return { fromDay, toDay, from: toInstant(fromDay, 0, biz.timezone), to: toInstant(toDay, 0, biz.timezone) };
}
export type Range = ReturnType<typeof lastDays>;

type Overview = Record<"leads" | "leads_booked" | "bookings" | "bookings_by_ai" | "visits" | "no_shows" | "collected_cents" | "outstanding_cents" | "overdue_cents" | "overdue_count" | "ai_messages", number> & { reply_seconds: number | null };
export async function overview(biz: Business, r: Range) {
  const p = [biz.id, r.from, r.to];
  const row = (await one(
    `select
      (select count(*) from deals where business_id=$1 and created_at>=$2 and created_at<$3)::int leads,
      (select count(*) from deals d where business_id=$1 and created_at>=$2 and created_at<$3 and (stage in ('booked','won') or exists(select 1 from appointments a where a.contact_id=d.contact_id and a.created_at>=d.created_at)))::int leads_booked,
      (select count(*) from appointments where business_id=$1 and created_at>=$2 and created_at<$3)::int bookings,
      (select count(*) from appointments where business_id=$1 and created_at>=$2 and created_at<$3 and booked_by='ai')::int bookings_by_ai,
      (select count(*) from appointments where business_id=$1 and starts_at>=$2 and starts_at<$3 and status='completed')::int visits,
      (select count(*) from appointments where business_id=$1 and starts_at>=$2 and starts_at<$3 and status='no_show')::int no_shows,
      (select coalesce(sum(total_cents),0) from invoices where business_id=$1 and status='paid' and paid_at>=$2 and paid_at<$3)::int collected_cents,
      (select coalesce(sum(total_cents),0) from invoices where business_id=$1 and status='sent')::int outstanding_cents,
      (select coalesce(sum(total_cents),0) from invoices i join businesses b on b.id=i.business_id where business_id=$1 and status='sent' and due_on < (now() at time zone b.timezone)::date)::int overdue_cents,
      (select count(*) from invoices i join businesses b on b.id=i.business_id where business_id=$1 and status='sent' and due_on < (now() at time zone b.timezone)::date)::int overdue_count,
      (select count(*) from messages where business_id=$1 and direction='out' and author='ai' and status<>'draft' and created_at>=$2 and created_at<$3)::int ai_messages,
      (select percentile_cont(0.5) within group (order by extract(epoch from f.at - m.created_at)) from messages m
         join lateral (select min(created_at) at from messages o where o.contact_id=m.contact_id and o.direction='out' and o.author in ('ai','staff') and o.status in ('sent','not_connected') and o.id>m.id) f on f.at is not null
         where m.business_id=$1 and m.direction='in' and m.channel<>'voice' and m.created_at>=$2 and m.created_at<$3)::float reply_seconds`, p))!;
  const spend = (await one<{ c: number }>("select coalesce(sum(spend_cents),0)::int c from ad_spend where business_id=$1 and day>=$2 and day<$3", [biz.id, r.fromDay, r.toDay]))!.c;
  return { ...(row as Overview), ad_spend_cents: spend };
}

export async function bySource(biz: Business, r: Range) {
  return q<{ source: string; leads: number; booked: number; won_cents: number; spend_cents: number }>(
    `with d as (select source, count(*)::int leads,
        count(*) filter (where stage in ('booked','won'))::int booked, coalesce(sum(value_cents) filter (where stage='won'),0)::int won_cents
        from deals where business_id=$1 and created_at>=$2 and created_at<$3 group by 1),
      s as (select source, sum(spend_cents)::int spend_cents from ad_spend where business_id=$1 and day>=$4 and day<$5 group by 1)
     select coalesce(d.source,s.source) source, coalesce(leads,0) leads, coalesce(booked,0) booked, coalesce(won_cents,0) won_cents, coalesce(spend_cents,0) spend_cents
     from d full join s on s.source=d.source order by 2 desc`, [biz.id, r.from, r.to, r.fromDay, r.toDay]);
}
export const pipeline = (bizId: number) => q<{ stage: string; n: number; value_cents: number }>(
  "select stage, count(*)::int n, coalesce(sum(value_cents),0)::int value_cents from deals where business_id=$1 and (closed_at is null or closed_at>now()-interval '30 days') group by 1", [bizId]);
export const byService = (biz: Business, r: Range) => q(
  `select s.name service, count(*)::int bookings, count(*) filter (where a.status='completed')::int completed, count(*) filter (where a.status='no_show')::int no_shows,
     coalesce(sum(a.price_cents) filter (where a.status='completed'),0)::int value_cents
   from appointments a join services s on s.id=a.service_id where a.business_id=$1 and a.starts_at>=$2 and a.starts_at<$3 group by 1 order by 5 desc`, [biz.id, r.from, r.to]);
export const campaignResults = (bizId: number) => q(
  `select c.id, c.name, c.status, c.channel, c.message, c.sent_at, c.created_by, count(r.contact_id)::int people, count(r.sent_at)::int sent, count(r.replied_at)::int replied, count(r.booked_appointment_id)::int booked,
     coalesce(sum(a.price_cents) filter (where a.status in ('booked','completed')),0)::int value_cents
   from campaigns c left join campaign_recipients r on r.campaign_id=c.id left join appointments a on a.id=r.booked_appointment_id
   where c.business_id=$1 group by c.id order by c.id desc limit 50`, [bizId]);
