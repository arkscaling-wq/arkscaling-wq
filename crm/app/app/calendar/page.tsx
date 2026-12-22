import Link from "next/link";
import { Form, Submit } from "@/components/form";
import { Tag, WHO } from "@/components/bits";
import { requireBusiness } from "@/lib/auth";
import { getContact } from "@/lib/contacts";
import { q } from "@/lib/db";
import { findSlots, services, staffFor } from "@/lib/schedule";
import { addDays, clock, hm, isDay, localDay, localMinutes, longDay, plainDay, toInstant, weekday } from "@/lib/time";
import { money } from "@/lib/util";
import { appUrl } from "@/lib/util";
import { bookAppointment, finishAppointment, moveAppointment } from "../actions";
import { ContactPicker } from "./picker";
export const metadata = { title: "Calendar" };

export default async function Calendar({ searchParams }: { searchParams: Promise<{ day?: string; a?: string; book?: string }> }) {
  const { biz } = await requireBusiness(), sp = await searchParams, tz = biz.timezone, today = localDay(new Date(), tz), day = isDay(sp.day) ? sp.day : today;
  const from = toInstant(day, 0, tz), to = toInstant(addDays(day, 1), 0, tz), open = biz.hours[weekday(day)];
  const [team, menu, appts, who] = await Promise.all([staffFor(biz.id), services(biz.id),
    q("select a.*, c.name customer, c.id cid, s.name service from appointments a join contacts c on c.id=a.contact_id join services s on s.id=a.service_id where a.business_id=$1 and a.starts_at>=$2 and a.starts_at<$3 and a.status<>'cancelled' order by a.starts_at", [biz.id, from, to]),
    Number(sp.book) ? getContact(biz.id, Number(sp.book)) : undefined]);
  const mins = appts.map((a) => localMinutes(a.starts_at, tz));
  const lo = Math.floor(Math.min(open ? hm(open[0]) : 540, ...mins) / 60) * 60, hi = Math.min(1440, Math.max(open ? hm(open[1]) : 1020, ...mins.map((m, i) => m + (+appts[i].ends_at - +appts[i].starts_at) / 60000)));
  const sel = appts.find((a) => a.id === Number(sp.a)), cols = team.filter((t) => t.active);
  const slots = sel?.status === "booked" ? (await findSlots(biz, sel.service_id, { days: 7, ignoreAppointment: sel.id })).filter((s, i, all) => all.findIndex((x) => x.startsAt === s.startsAt) === i) : [];
  return <>
    <div className="head"><h1>{longDay(from, tz)}</h1><div className="row"><div className="seg"><Link href={`?day=${addDays(day, -1)}`} aria-label="Previous day">Back</Link><Link href="?" aria-current={day === today || undefined}>Today</Link><Link href={`?day=${addDays(day, 1)}`} aria-label="Next day">Next</Link></div></div></div>
    <div className="seg" style={{ marginBottom: 14 }}>{Array.from({ length: 7 }, (_, i) => addDays(day, i - 1)).map((d) => <Link key={d} href={`?day=${d}`} aria-current={d === day || undefined}>{plainDay(d)}</Link>)}</div>
    <div className="two">
      <div>{!open && <p className="note warn" style={{ marginBottom: 12 }}>You&rsquo;re closed this day. Your team can still add bookings.</p>}
        <div className="cal" style={{ gridTemplateColumns: `58px repeat(${Math.max(cols.length, 1)}, minmax(130px, 1fr))` }}>
          <div className="cal-head" />{cols.map((t) => <div key={t.id} className="cal-head">{t.name}</div>)}
          <div style={{ position: "relative", height: (hi - lo) / 60 * 64 }}>{Array.from({ length: Math.ceil((hi - lo) / 60) }, (_, i) => <span key={i} className="cal-time" style={{ top: i * 64 }}>{clock(toInstant(day, lo + i * 60, tz), tz).replace(":00", "")}</span>)}</div>
          {cols.map((t) => <div key={t.id} className="cal-col">{appts.filter((a) => a.staff_id === t.id).map((a) => <Link key={a.id} href={`?day=${day}&a=${a.id}`} scroll={false} className={`cal-appt ${a.status} ${+a.ends_at - +a.starts_at < 2700000 ? "short" : ""}`} aria-current={a.id === sel?.id || undefined} style={{ top: (localMinutes(a.starts_at, tz) - lo) / 60 * 64 + 1, height: (+a.ends_at - +a.starts_at) / 3600000 * 64 - 3 }}><b>{a.customer || "No name"}</b>{+a.ends_at - +a.starts_at < 2700000 ? " " : <br />}{clock(a.starts_at, tz)} {a.service}{a.status === "no_show" && " (no-show)"}</Link>)}</div>)}
        </div></div>
      <div className="stack-l">
        {sel && <section className="sheet stack"><div className="row between"><h2>{sel.service}</h2><Tag s={sel.status} /></div>
          <p><Link href={`/app/contacts/${sel.cid}`}>{sel.customer || "No name"}</Link><br />{longDay(sel.starts_at, tz)}, {clock(sel.starts_at, tz)} to {clock(sel.ends_at, tz)}<br /><span className="soft">{money(sel.price_cents)}. Booked by: {WHO[sel.booked_by] ?? sel.booked_by}</span></p>
          {sel.status === "booked" && <><Form action={finishAppointment} className="row"><input type="hidden" name="id" value={sel.id} /><Submit name="status" value="completed">{sel.price_cents ? "Complete and invoice" : "Complete visit"}</Submit><Submit className="btn quiet" name="status" value="no_show">No-show</Submit><Submit className="btn danger" name="status" value="cancelled" confirm="Cancel this appointment?">Cancel it</Submit></Form>
            <Form action={moveAppointment} className="row"><input type="hidden" name="id" value={sel.id} /><label className="f" style={{ flex: 1 }}>Move to<select name="starts_at">{slots.map((s) => <option key={s.startsAt} value={s.startsAt}>{s.label}</option>)}</select></label><Submit className="btn quiet">Move</Submit></Form></>}
        </section>}
        <section className="sheet"><h2>New booking</h2><Form action={bookAppointment} reset className="stack">
          <ContactPicker initial={who ? { id: who.id, name: who.name } : undefined} />
          <label className="f">Service<select name="service">{menu.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.duration_min} min, {money(s.price_cents)}</option>)}</select></label>
          <label className="f">With<select name="staff"><option value="">Whoever is free</option>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <div className="grid2"><label className="f">Day<input type="date" name="day" defaultValue={day} required /></label><label className="f">Time<input type="time" name="time" step={900} defaultValue="10:00" required /></label></div>
          <Submit>Book it</Submit></Form></section>
        <p className="small soft">Customers can book themselves at <a href={`/b/${biz.slug}`} target="_blank">{appUrl().replace(/^https?:\/\//, "")}/b/{biz.slug}</a></p>
      </div>
    </div></>;
}
