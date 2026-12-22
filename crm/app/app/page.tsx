import Link from "next/link";
import { Form, Submit } from "@/components/form";
import { requireBusiness } from "@/lib/auth";
import { q } from "@/lib/db";
import { bySource, lastDays, overview } from "@/lib/reports";
import { gaps, staffFor } from "@/lib/schedule";
import { addDays, ago, clock, hm, localDay, localMinutes, longDay, toInstant, weekday } from "@/lib/time";
import { firstName, money } from "@/lib/util";
import { connected } from "@/lib/providers";
import { AskBar } from "./ask/chat";
import { readAlerts } from "./actions";

export default async function Today() {
  const { s, biz } = await requireBusiness(), tz = biz.timezone, now = new Date();
  // After closing (or on a day off) the useful day is the next open one.
  let day = localDay(now, tz); const real = day;
  for (let i = 0; i < 8; i++) { const h = biz.hours[weekday(day)]; if (h && (day !== real || localMinutes(now, tz) < hm(h[1]) - 30)) break; day = addDays(day, 1); }
  const open = biz.hours[weekday(day)], from = toInstant(day, 0, tz), to = toInstant(addDays(day, 1), 0, tz);
  const [team, appts, free, m, sources, alerts] = await Promise.all([
    staffFor(biz.id),
    q("select a.*, c.name customer, s.name service from appointments a join contacts c on c.id=a.contact_id join services s on s.id=a.service_id where a.business_id=$1 and a.starts_at>=$2 and a.starts_at<$3 and a.status in ('booked','completed') order by a.starts_at", [biz.id, from, to]),
    gaps(biz, day), overview(biz, lastDays(biz, 30)), bySource(biz, lastDays(biz, 30)),
    q("select * from alerts where business_id=$1 and read_at is null order by id desc limit 8", [biz.id]),
  ]);
  const lo = open ? hm(open[0]) : 540, hi = open ? hm(open[1]) : 1080, pos = (d: Date) => ((localMinutes(d, tz) - lo) / (hi - lo)) * 100;
  const worth = free.reduce((a, g) => a + g.worthCents, 0), dayName = day === real ? "today" : day === addDays(real, 1) ? "tomorrow" : longDay(from, tz).split(",")[0];
  const booked = appts.reduce((a, x) => a + x.price_cents, 0);
  const missing = [!connected.ai() && "Claude", !connected.sms() && "texting", !connected.email() && "email", !connected.payments() && "card payments"].filter(Boolean);
  return <div className="stack-l">
    <div><div className="head" style={{ marginBottom: 14 }}><h1>{longDay(now, tz)}</h1><span className="soft hide-s">Signed in as {firstName(s.user.name)}</span></div><AskBar /></div>
    {missing.length > 0 && <p className="note warn">Not connected yet: {missing.join(", ")}. Nothing will be delivered to customers on those channels until your agency connects them.</p>}

    <section className="dayline" aria-label="Day overview">
      <h2>{open ? worth ? `About ${money(worth)} of open time ${dayName}` : `${dayName[0].toUpperCase() + dayName.slice(1)} is full` : "Closed all week"}</h2>
      <p className="sub">{appts.length} booked, worth {money(booked)}. Tap an open slot to fill it.</p>
      {open && <div className="dl-scroll" tabIndex={0}><div className="dl">
        <div className="dl-row"><span className="dl-name" /><div className="dl-hours">{Array.from({ length: Math.floor((hi - lo) / 120) + 1 }, (_, i) => <span key={i} style={{ left: `${(i * 120 / (hi - lo)) * 100}%` }}>{clock(toInstant(day, lo + i * 120, tz), tz).replace(":00", "")}</span>)}</div></div>
        {team.map((t) => <div className="dl-row" key={t.id}><span className="dl-name">{t.name}</span><div className="dl-track">
          {appts.filter((a) => a.staff_id === t.id).map((a) => <Link key={a.id} href={`/app/calendar?day=${day}&a=${a.id}`} className={`dl-appt ${a.status === "completed" ? "done" : ""}`} style={{ left: `${Math.max(0, pos(a.starts_at))}%`, width: `${((+a.ends_at - +a.starts_at) / 60000 / (hi - lo)) * 100}%` }} title={`${clock(a.starts_at, tz)} ${a.customer}, ${a.service}`}><b>{firstName(a.customer)}</b>{a.service}</Link>)}
          {free.filter((g) => g.staffId === t.id).map((g) => <Link key={+g.start} href={`/app/reactivate?gap=${encodeURIComponent(g.label)}`} className="dl-gap" style={{ left: `${pos(g.start)}%`, width: `calc(${(g.minutes / (hi - lo)) * 100}% - 3px)` }} title={`Fill ${g.label}`}><b>{money(g.worthCents)}</b>open</Link>)}
          {day === real && localMinutes(now, tz) > lo && localMinutes(now, tz) < hi && <span className="dl-now" style={{ left: `${pos(now)}%` }} />}
        </div></div>)}
      </div></div>}
    </section>

    <div className="two">
      <section className="sheet"><h2>Last 30 days</h2><div className="figs">
        <div className="fig"><b>{m.leads}</b><span>new leads</span></div>
        <div className="fig"><b>{m.leads ? Math.round((m.leads_booked / m.leads) * 100) : 0}%</b><span>of leads booked</span></div>
        <div className="fig"><b>{m.bookings_by_ai} of {m.bookings}</b><span>bookings made by {biz.ai_name}</span></div>
        <div className="fig"><b>{money(m.collected_cents)}</b><span>collected</span></div>
        <div className="fig"><b className={m.overdue_cents ? "bad" : ""}>{money(m.overdue_cents)}</b><span>{m.overdue_count ? <Link href="/app/invoices?show=overdue">overdue on {m.overdue_count} invoice{m.overdue_count > 1 && "s"}</Link> : "overdue"}</span></div>
        <div className="fig"><b>{m.reply_seconds === null ? "None yet" : m.reply_seconds < 90 ? `${Math.round(m.reply_seconds)}s` : `${Math.round(m.reply_seconds / 60)}m`}</b><span>typical reply time</span></div>
      </div></section>
      <section className="sheet"><div className="row between" style={{ marginBottom: 12 }}><h2>Needs you</h2>{alerts.length > 0 && <Form action={readAlerts} quiet><Submit className="btn plain sm">Clear all</Submit></Form>}</div>
        {alerts.length ? <ul className="list">{alerts.map((a) => <li key={a.id}><Link href={a.href ?? "/app"} className="strong">{a.title}</Link><p className="small soft">{a.body}{a.body && <br />}{ago(a.created_at)}</p></li>)}</ul> : <p className="empty">Nothing right now. Overdue invoices, low stock and customers who need a person show up here.</p>}</section>
    </div>

    <section className="sheet"><h2>Where bookings come from</h2><div className="scroll"><table><thead><tr><th>Source</th><th className="right">Leads</th><th className="right">Booked</th><th className="right">Won</th><th className="right">Ad spend</th><th className="right">Cost per booking</th></tr></thead>
      <tbody>{sources.map((r) => <tr key={r.source}><td>{r.source}</td><td className="right num">{r.leads}</td><td className="right num">{r.booked}</td><td className="right num">{money(r.won_cents)}</td><td className="right num">{r.spend_cents ? money(Math.round(r.spend_cents / 100) * 100) : "None"}</td><td className="right num">{r.spend_cents ? r.booked ? money(Math.round(r.spend_cents / r.booked / 100) * 100) : "No bookings" : "Free"}</td></tr>)}</tbody></table></div>
      {!sources.length && <p className="empty">No leads in the last 30 days.</p>}</section>
  </div>;
}
