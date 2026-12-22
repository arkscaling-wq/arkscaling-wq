import Link from "next/link";
import { Form, Submit } from "@/components/form";
import { requireBusiness } from "@/lib/auth";
import { q } from "@/lib/db";
import { ago } from "@/lib/time";
import { money, showPhone, str } from "@/lib/util";
import { addContact } from "../actions";
export const metadata = { title: "Customers" };
const SORT: Record<string, [string, string]> = { newest: ["Newest", "c.id desc"], spent: ["Spent most", "spent desc"], quiet: ["Gone quiet", "c.last_visit_at asc nulls last"] };
export default async function Contacts({ searchParams }: { searchParams: Promise<{ q?: string; sort?: string }> }) {
  const { biz } = await requireBusiness(), sp = await searchParams, term = str(sp.q, 80), sort = Object.hasOwn(SORT, sp.sort ?? "") ? sp.sort! : "newest";
  const digits = term.replace(/\D/g, "");
  const rows = await q(`select c.*, coalesce((select sum(total_cents) from invoices where contact_id=c.id and status='paid'),0)::int spent, (select count(*) from appointments where contact_id=c.id and status='completed')::int visits
    from contacts c where business_id=$1 and ($2='' or name ilike '%'||$2||'%' or email ilike '%'||$2||'%' or ($3<>'' and phone like '%'||$3||'%') or $2=any(tags)) order by ${SORT[sort][1]} limit 200`, [biz.id, term, digits]);
  return <><div className="head"><h1>Customers</h1><form className="row"><label className="sr" htmlFor="s">Search</label><input id="s" name="q" type="search" defaultValue={term} placeholder="Name, number, email or tag" style={{ width: 260 }} /><button className="btn quiet">Search</button></form></div>
    <div className="stack-l"><section className="sheet"><details><summary>Add a customer</summary><Form action={addContact} className="grid2"><label className="f">Name<input name="name" required /></label><label className="f">Mobile number<input name="phone" type="tel" /></label><label className="f">Email<input name="email" type="email" /></label><label className="f">Interested in<input name="interest" /></label>
      <label className="check" style={{ gridColumn: "1/-1" }}><input type="checkbox" name="consent" />They agreed in writing to get texts and emails, including offers</label><Submit>Add customer</Submit></Form></details></section>
      <section className="sheet"><div className="seg" style={{ marginBottom: 14 }}>{Object.entries(SORT).map(([k, [l]]) => <Link key={k} href={`?sort=${k}&q=${encodeURIComponent(term)}`} aria-current={k === sort || undefined}>{l}</Link>)}</div>
        <div className="scroll"><table><thead><tr><th>Name</th><th className="hide-s">Contact</th><th className="hide-s">Came from</th><th className="right">Visits</th><th className="right">Spent</th><th className="right">Last visit</th></tr></thead>
        <tbody>{rows.map((c) => <tr key={c.id}><td><Link href={`/app/contacts/${c.id}`} className="strong">{c.name || showPhone(c.phone) || c.email || "Website visitor"}</Link> {c.tags.map((t: string) => <span key={t} className="tag">{t}</span>)}{c.opted_out_at && <span className="tag mute">Opted out</span>}</td><td className="hide-s small">{showPhone(c.phone)}<br /><span className="soft">{c.email}</span></td><td className="hide-s">{c.source}</td><td className="right num">{c.visits}</td><td className="right num">{money(c.spent)}</td><td className="right">{ago(c.last_visit_at)}</td></tr>)}</tbody></table></div>
        {!rows.length && <p className="empty">{term ? "Nobody matches that search." : "No customers yet. Add one above, or connect your lead forms in Settings."}</p>}</section></div></>;
}
