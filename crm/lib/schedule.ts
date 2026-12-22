import { one, q, tx } from "./db";
import { emit } from "./automations";
import { getBusiness, moveDeal, mustContact } from "./contacts";
import { notify } from "./alerts";
import type { Business, Service, Slot, Staff } from "./types";
import { addDays, clock, dayLabel, hm, isDay, localDay, toInstant, weekday, when } from "./time";
import { UserError } from "./util";

const STEP = 30;
export const services = (bizId: number) => q<Service>("select * from services where business_id=$1 and active order by id", [bizId]);
export const staffFor = (bizId: number) => q<Staff>("select * from staff where business_id=$1 and active order by id", [bizId]);
const does = (s: Staff, serviceId: number) => !s.service_ids?.length || s.service_ids.includes(serviceId);

type Busy = { staff_id: number; starts_at: Date; ends_at: Date };
export const busyBetween = (bizId: number, from: Date, to: Date, ignore = 0) => q<Busy>(
  "select staff_id, starts_at, ends_at from appointments where business_id=$1 and status in ('booked','completed') and starts_at<$3 and ends_at>$2 and id<>$4",
  [bizId, from, to, ignore]);

export async function findSlots(biz: Business, serviceId: number, o: { from?: string; days?: number; staffId?: number; ignoreAppointment?: number } = {}): Promise<Slot[]> {
  const svc = await one<Service>("select * from services where id=$1 and business_id=$2 and active", [serviceId, biz.id]);
  if (!svc) return [];
  const team = (await staffFor(biz.id)).filter((s) => does(s, svc.id) && (!o.staffId || s.id === o.staffId));
  const earliest = Date.now() + biz.booking_notice_min * 60_000;
  const today = localDay(new Date(), biz.timezone);
  const first = isDay(o.from) && o.from > today ? o.from : today;
  const days = Math.min(Math.max(o.days ?? 7, 1), 31);
  const busy = await busyBetween(biz.id, toInstant(first, 0, biz.timezone), toInstant(addDays(first, days + 1), 0, biz.timezone), o.ignoreAppointment);
  const out: Slot[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(first, i), open = biz.hours[weekday(day)];
    if (!open) continue;
    for (let m = hm(open[0]); m + svc.duration_min <= hm(open[1]); m += STEP) {
      const start = toInstant(day, m, biz.timezone), end = new Date(start.getTime() + svc.duration_min * 60_000);
      if (start.getTime() < earliest) continue;
      for (const s of team) {
        if (busy.some((b) => b.staff_id === s.id && b.starts_at < end && b.ends_at > start)) continue;
        out.push({ startsAt: start.toISOString(), staffId: s.id, staffName: s.name, label: when(start, biz.timezone) });
      }
    }
  }
  return out;
}

/** A few well-spread choices rather than a wall of times: up to two a day, one provider per time. */
export function pickSlots(slots: Slot[], tz: string, n = 4): Slot[] {
  const seen = new Set<string>(), byDay = new Map<string, Slot[]>();
  for (const s of slots) {
    if (seen.has(s.startsAt)) continue;
    seen.add(s.startsAt);
    const d = localDay(new Date(s.startsAt), tz);
    byDay.set(d, [...(byDay.get(d) ?? []), s]);
  }
  const out: Slot[] = [];
  for (const list of byDay.values()) {
    out.push(list[0]);
    if (list.length > 4) out.push(list[Math.floor(list.length * 0.65)]);
    if (out.length >= n) break;
  }
  return out.slice(0, n);
}

const taken = (e: any) => e?.code === "23P01" || /no_double_booking/.test(String(e?.message));

export async function book(biz: Business, a: { contactId: number; serviceId: number; startsAt: string | Date; staffId?: number; by: string; anyTime?: boolean }) {
  const c = await mustContact(biz.id, a.contactId);
  const start = new Date(a.startsAt);
  if (Number.isNaN(start.getTime())) throw new UserError("That isn't a valid time.");
  const svc = (await services(biz.id)).find((s) => s.id === a.serviceId);
  if (!svc) throw new UserError("That service isn't available.");
  let candidates: number[];
  if (a.anyTime) { // Staff may book outside opening hours; customers and the assistant can't.
    candidates = (await staffFor(biz.id)).filter((s) => does(s, svc.id) && (!a.staffId || s.id === a.staffId)).map((s) => s.id);
    if (!candidates.length) throw new UserError("That person doesn't offer this service.");
  } else {
    const slots = await findSlots(biz, svc.id, { from: localDay(start, biz.timezone), days: 1, staffId: a.staffId });
    candidates = slots.filter((s) => s.startsAt === start.toISOString()).map((s) => s.staffId);
  }
  const end = new Date(start.getTime() + svc.duration_min * 60_000);
  for (const staffId of candidates) {
    try {
      const appt = await tx(async () => {
        const row = (await one<{ id: number }>(
          `insert into appointments(business_id,contact_id,service_id,staff_id,starts_at,ends_at,price_cents,booked_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
          [biz.id, c.id, svc.id, staffId, start, end, svc.price_cents, a.by]))!;
        const deal = await one<{ id: number }>("select id from deals where contact_id=$1 and stage in ('new','talking','booked') order by id desc limit 1", [c.id]);
        if (deal) await q("update deals set stage='booked', title=$2, value_cents=$3, updated_at=now() where id=$1", [deal.id, svc.name, svc.price_cents]);
        else await q("insert into deals(business_id,contact_id,title,value_cents,stage,source) values ($1,$2,$3,$4,'booked','repeat')", [biz.id, c.id, svc.name, svc.price_cents]);
        await q(`update campaign_recipients set booked_appointment_id=$2 where contact_id=$1 and booked_appointment_id is null and sent_at > now() - interval '30 days'`, [c.id, row.id]);
        return row;
      });
      await emit(biz, "appointment_booked", { contactId: c.id, appointmentId: appt.id });
      await emit(biz, "before_appointment", { contactId: c.id, appointmentId: appt.id, startsAt: start.toISOString() });
      if (a.by !== "staff") await notify(biz, { kind: "booking", title: `${c.name || "New customer"} booked ${svc.name}`, body: when(start, biz.timezone), href: `/app/calendar?day=${localDay(start, biz.timezone)}` });
      return { id: appt.id, service: svc.name, when: when(start, biz.timezone), staffId };
    } catch (e) { if (!taken(e)) throw e; }
  }
  throw new UserError("That time was just taken or isn't open. Pick another.");
}

export async function reschedule(biz: Business, apptId: number, startsAt: string, contactId?: number) {
  const a = await one("select * from appointments where id=$1 and business_id=$2 and status='booked'", [apptId, biz.id]);
  if (!a || (contactId && a.contact_id !== contactId)) throw new UserError("I can't find that appointment.");
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) throw new UserError("That isn't a valid time.");
  const slots = (await findSlots(biz, a.service_id, { from: localDay(start, biz.timezone), days: 1, ignoreAppointment: a.id })).filter((s) => s.startsAt === start.toISOString());
  const slot = slots.find((s) => s.staffId === a.staff_id) ?? slots[0];
  if (!slot) throw new UserError("That time isn't open. Pick another.");
  try {
    await q("update appointments set starts_at=$2::timestamptz, ends_at=$2::timestamptz + (ends_at-starts_at), staff_id=$3 where id=$1", [a.id, start, slot.staffId]);
  } catch (e) { if (taken(e)) throw new UserError("That time was just taken. Pick another."); throw e; }
  await emit(biz, "before_appointment", { contactId: a.contact_id, appointmentId: a.id, startsAt: start.toISOString() });
  return { when: when(start, biz.timezone) };
}

export async function setStatus(biz: Business, apptId: number, status: "completed" | "no_show" | "cancelled", contactId?: number) {
  const a = await one("update appointments set status=$3 where id=$1 and business_id=$2 and status='booked' and ($4::int is null or contact_id=$4) returning *", [apptId, biz.id, status, contactId ?? null]);
  if (!a) throw new UserError("I can't find that appointment.");
  if (status === "completed") {
    await q("update contacts set last_visit_at=greatest(coalesce(last_visit_at,$2::timestamptz),$2::timestamptz) where id=$1", [a.contact_id, a.starts_at]);
    await moveDeal(biz.id, a.contact_id, "won", ["new", "talking", "booked"]);
    await emit(biz, "appointment_completed", { contactId: a.contact_id, appointmentId: a.id });
  } else {
    await moveDeal(biz.id, a.contact_id, "talking", ["booked"]);
    if (status === "no_show") await emit(biz, "no_show", { contactId: a.contact_id, appointmentId: a.id });
  }
  return a;
}

export type Gap = { staffId: number; staffName: string; day: string; start: Date; end: Date; minutes: number; label: string; worthCents: number };
/** Unsold time worth filling, priced at what an average hour on the menu earns. */
export async function gaps(biz: Business, day: string, minMinutes = 60): Promise<Gap[]> {
  const open = biz.hours[weekday(day)];
  if (!open) return [];
  const [team, menu] = await Promise.all([staffFor(biz.id), services(biz.id)]);
  const rates = menu.filter((s) => s.price_cents > 0).map((s) => s.price_cents / s.duration_min).sort((a, b) => a - b);
  const rate = rates[Math.floor((rates.length - 1) / 2)] ?? 0;
  const from = new Date(Math.max(toInstant(day, hm(open[0]), biz.timezone).getTime(), Math.ceil(Date.now() / 1_800_000) * 1_800_000));
  const to = toInstant(day, hm(open[1]), biz.timezone);
  const busy = await busyBetween(biz.id, from, to);
  const out: Gap[] = [];
  for (const s of team) {
    let cur = from.getTime();
    const mine = busy.filter((b) => b.staff_id === s.id).sort((a, b) => +a.starts_at - +b.starts_at);
    for (const b of [...mine, { starts_at: to, ends_at: to }]) {
      const mins = (+b.starts_at - cur) / 60_000;
      if (mins >= minMinutes) {
        const st = new Date(cur), en = new Date(+b.starts_at);
        out.push({ staffId: s.id, staffName: s.name, day, start: st, end: en, minutes: mins, label: `${dayLabel(st, biz.timezone)}, ${clock(st, biz.timezone)} to ${clock(en, biz.timezone)}`, worthCents: Math.round((rate * mins) / 100) * 100 });
      }
      cur = Math.max(cur, +b.ends_at);
    }
  }
  return out;
}
export { getBusiness };
