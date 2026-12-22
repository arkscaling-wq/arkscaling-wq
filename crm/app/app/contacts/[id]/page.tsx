import Link from "next/link";
import { notFound } from "next/navigation";
import { Form, Submit } from "@/components/form";
import { Tag } from "@/components/bits";
import { requireBusiness } from "@/lib/auth";
import { getContact } from "@/lib/contacts";
import { q } from "@/lib/db";
import { ago, plainDay, when } from "@/lib/time";
import { money, showPhone } from "@/lib/util";
import { optOutContact, saveContact } from "../../actions";
export const metadata = { title: "Customer" };
export default async function Customer({ params }: { params: Promise<{ id: string }> }) {
  const { biz } = await requireBusiness(), n = Number((await params).id), c = Number.isInteger(n) && n < 2147483647 ? await getContact(biz.id, n) : undefined;
  if (!c) notFound();
  const [appts, inv, msgs, camp] = await Promise.all([
    q("select a.*, s.name service, st.name provider from appointments a join services s on s.id=a.service_id join staff st on st.id=a.staff_id where contact_id=$1 order by starts_at desc limit 50", [c.id]),
    q("select *, due_on::text due, status='sent' and due_on < (now() at time zone $2)::date overdue from invoices where contact_id=$1 order by id desc limit 50", [c.id, biz.timezone]),
    q("select id, body, direction, channel, created_at from messages where contact_id=$1 and status<>'draft' order by id desc limit 15", [c.id]),
    q("select p.name, r.sent_at, r.replied_at, r.booked_appointment_id from campaign_recipients r join campaigns p on p.id=r.campaign_id where contact_id=$1 and r.sent_at is not null order by r.sent_at desc limit 10", [c.id]),
  ]);
  const done = appts.filter((a) => a.status === "completed"), spent = inv.filter((i) => i.status === "paid").reduce((s, i) => s + i.total_cents, 0);
  const fav = Object.entries(done.reduce<Record<string, number>>((m, a) => ({ ...m, [a.service]: (m[a.service] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0]?.[0];
  // The rhythm a front desk would notice: how often they really come in.
  const span = done.length > 1 ? (+done[0].starts_at - +done.at(-1)!.starts_at) / 86400000 / (done.length - 1) : null;
  const noShows = appts.filter((a) => a.status === "no_show").length;
  const events = [...appts.map((a) => ({ at: a.starts_at as Date, text: `${a.service} with ${a.provider}`, tag: a.status, extra: when(a.starts_at, biz.timezone) })), ...msgs.map((m) => ({ at: m.created_at as Date, text: m.body.slice(0, 160), tag: "", extra: `${m.direction === "in" ? "They wrote" : "You wrote"}, ${ago(m.created_at)}` })), ...camp.map((x) => ({ at: x.sent_at as Date, text: `Campaign: ${x.name}`, tag: "", extra: x.booked_appointment_id ? "Booked from it" : x.replied_at ? "Replied" : "No reply" }))].sort((a, b) => +b.at - +a.at).slice(0, 30);
  return <><div className="head"><div><h1>{c.name || showPhone(c.phone) || c.email || "Website visitor"}</h1><p className="soft">Customer since {c.created_at.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: biz.timezone })}, from {c.source}</p></div><div className="row"><Link className="btn quiet" href={`/app/inbox?c=${c.id}`}>Message</Link><Link className="btn" href={`/app/calendar?book=${c.id}`}>Book a visit</Link></div></div>
    <div className="two"><div className="stack-l">
      <section className="sheet"><div className="figs"><div className="fig"><b>{money(spent)}</b><span>spent</span></div><div className="fig"><b>{done.length}</b><span>visits{noShows ? `, ${noShows} no-show${noShows > 1 ? "s" : ""}` : ""}</span></div><div className="fig"><b>{span ? `${Math.round(span)} days` : "Too early"}</b><span>between visits</span></div><div className="fig"><b style={{ fontSize: 19, lineHeight: "30px" }}>{fav ?? "None yet"}</b><span>usual service</span></div></div></section>
      <section className="sheet"><h2>History</h2>{events.length ? <ul className="list">{events.map((e, i) => <li key={i}><div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}><span className="pre">{e.text}</span>{e.tag && <Tag s={e.tag} />}</div><p className="small soft">{e.extra}</p></li>)}</ul> : <p className="empty">Nothing yet.</p>}</section></div>
      <div className="stack-l"><section className="sheet"><h2>Details</h2><Form action={saveContact} className="stack"><input type="hidden" name="id" value={c.id} /><label className="f">Name<input name="name" defaultValue={c.name} /></label><label className="f">Mobile number<input name="phone" type="tel" defaultValue={showPhone(c.phone)} /></label><label className="f">Email<input name="email" type="email" defaultValue={c.email ?? ""} /></label><label className="f">Tags<span className="hint">Separate with commas</span><input name="tags" defaultValue={c.tags.join(", ")} /></label><label className="f">Preferences<span className="hint">{biz.ai_name} reads these</span><textarea name="preferences" defaultValue={c.preferences} rows={2} /></label><label className="f">Private notes<span className="hint">Only your team sees these</span><textarea name="notes" defaultValue={c.notes} rows={3} /></label>
        {c.opted_out_at ? <p className="note err">They asked not to be contacted on {when(c.opted_out_at, biz.timezone)}. They can text START to undo it.</p> : <label className="check"><input type="checkbox" name="consent" defaultChecked={c.sms_consent || c.email_consent} />Agreed in writing to marketing texts and emails</label>}{c.consent_note && !c.opted_out_at && <p className="small soft">{c.consent_note}</p>}<Submit>Save details</Submit></Form>{!c.opted_out_at && <Form action={optOutContact}><input type="hidden" name="id" value={c.id} /><Submit className="btn danger sm" confirm="Stop all messages to this person? Only they can undo it.">Stop all contact</Submit></Form>}</section>
        <section className="sheet"><h2>Invoices</h2>{inv.length ? <ul className="list">{inv.map((i) => <li key={i.id} className="row between"><span><a href={`/i/${i.token}`} target="_blank">{i.number}</a>, {money(i.total_cents)}<br /><span className="small soft">Due {plainDay(i.due)}</span></span><Tag s={i.overdue ? "overdue" : i.status} /></li>)}</ul> : <p className="empty">No invoices.</p>}</section></div></div></>;
}
