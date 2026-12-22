import Link from "next/link";
import { notFound } from "next/navigation";
import { Form, Submit } from "@/components/form";
import { Consent } from "@/components/consent";
import { businessBySlug } from "@/lib/contacts";
import { findSlots, services } from "@/lib/schedule";
import { addDays, clock, isDay, localDay, plainDay } from "@/lib/time";
import { money } from "@/lib/util";
import { bookOnline } from "../actions";
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) { return { title: { absolute: `Book with ${(await businessBySlug((await params).slug))?.name ?? "us"}` } }; }
export default async function Book({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ s?: string; from?: string }> }) {
  const biz = await businessBySlug((await params).slug); if (!biz) notFound();
  const sp = await searchParams, menu = await services(biz.id), svc = menu.find((m) => m.id === Number(sp.s)), today = localDay(new Date(), biz.timezone), from = isDay(sp.from) && sp.from > today ? sp.from : today;
  const seen = new Set<string>(), days = new Map<string, { startsAt: string; time: string }[]>();
  if (svc) for (const x of await findSlots(biz, svc.id, { from, days: 5 })) { if (seen.has(x.startsAt)) continue; seen.add(x.startsAt); const d = new Date(x.startsAt), k = localDay(d, biz.timezone); days.set(k, [...(days.get(k) ?? []), { startsAt: x.startsAt, time: clock(d, biz.timezone) }]); }
  return <div className="pub stack-l"><div><h1>{biz.name}</h1>{biz.address && <p className="soft">{biz.address}</p>}</div>
    {!svc ? <section><h2 style={{ marginBottom: 10 }}>What would you like to book?</h2><ul className="list">{menu.map((m) => <li key={m.id}><Link href={`?s=${m.id}`} style={{ textDecoration: "none", color: "inherit" }}><div className="row between"><span className="strong">{m.name}</span><span className="num">{m.price_cents ? money(m.price_cents) : "Free"}</span></div><p className="small soft">{m.duration_min} minutes. {m.description}</p></Link></li>)}</ul></section>
      : <Form action={bookOnline} className="stack-l"><input type="hidden" name="biz" value={biz.slug} /><input type="hidden" name="service" value={svc.id} />
        <section><div className="row between"><h2>{svc.name}, {svc.price_cents ? money(svc.price_cents) : "free"}</h2><Link href="?">Change</Link></div>
          {[...days].map(([d, list]) => <fieldset key={d} style={{ border: 0, padding: 0, margin: "16px 0 0" }}><legend className="strong" style={{ marginBottom: 6 }}>{plainDay(d)}</legend><div className="slots">{list.map((x) => <label key={x.startsAt} className="pick"><input type="radio" name="slot" value={x.startsAt} required /><span className="num" style={{ textAlign: "center" }}>{x.time}</span></label>)}</div></fieldset>)}{!days.size && <p className="empty">Nothing open these days.</p>}
          <div className="row" style={{ marginTop: 14 }}>{from > today && <Link className="btn quiet" href={`?s=${svc.id}&from=${addDays(from, -5)}`}>Earlier</Link>}<Link className="btn quiet" href={`?s=${svc.id}&from=${addDays(from, 5)}`}>Later dates</Link></div></section>
        <section className="stack"><h2>Your details</h2><label className="f">Name<input name="name" autoComplete="name" required /></label><label className="f">Mobile number<input name="phone" type="tel" autoComplete="tel" required /></label><label className="f">Email<input name="email" type="email" autoComplete="email" /></label><Consent business={biz.name} /><Submit>Book it</Submit></section></Form>}</div>;
}
