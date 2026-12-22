import Link from "next/link";
import { Form, Submit } from "@/components/form";
import { Tag } from "@/components/bits";
import { requireBusiness } from "@/lib/auth";
import { q } from "@/lib/db";
import { plainDay } from "@/lib/time";
import { money } from "@/lib/util";
import { invoiceAction, newInvoice } from "../actions";
import { ContactPicker } from "../calendar/picker";
import { Lines } from "./lines";
export const metadata = { title: "Invoices" };
const SHOW: Record<string, [string, string]> = { all: ["All", "true"], overdue: ["Overdue", "x.overdue"], unpaid: ["Unpaid", "x.status='sent'"], paid: ["Paid", "x.status='paid'"] };
export default async function Invoices({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { biz } = await requireBusiness(), k = (await searchParams).show ?? "", show = Object.hasOwn(SHOW, k) ? k : "all";
  const base = "with x as (select i.*, i.due_on::text due, c.name, i.status='sent' and i.due_on < (now() at time zone $2)::date overdue from invoices i join contacts c on c.id=i.contact_id where i.business_id=$1)";
  const [rows, [t]] = await Promise.all([q(`${base} select * from x where ${SHOW[show][1]} order by overdue desc, id desc limit 200`, [biz.id, biz.timezone]),
    q(`${base} select coalesce(sum(total_cents) filter (where overdue),0)::int late, coalesce(sum(total_cents) filter (where status='sent'),0)::int open, coalesce(sum(total_cents) filter (where status='paid' and paid_at>now()-interval '30 days'),0)::int paid from x`, [biz.id, biz.timezone])]);
  return <><div className="head"><h1>Invoices</h1><div className="seg">{Object.entries(SHOW).map(([k, [l]]) => <Link key={k} href={`?show=${k}`} aria-current={k === show || undefined}>{l}</Link>)}</div></div>
    <div className="stack-l"><section className="sheet"><div className="figs"><div className="fig"><b className={t.late ? "bad" : ""}>{money(t.late)}</b><span>overdue</span></div><div className="fig"><b>{money(t.open)}</b><span>unpaid in total</span></div><div className="fig"><b>{money(t.paid)}</b><span>paid in the last 30 days</span></div></div></section>
      <section className="sheet"><details><summary>New invoice</summary><Form action={newInvoice} reset className="stack" style={{ maxWidth: 620 }}><ContactPicker existingOnly /><Lines /><label className="f" style={{ maxWidth: 180 }}>Days until due<input name="due" type="number" min={0} max={365} defaultValue={14} /></label><label className="check"><input type="checkbox" name="send" defaultChecked />Send it now by email, or by text if there&rsquo;s no email</label><Submit>Create invoice</Submit></Form></details></section>
      <section className="sheet"><div className="scroll"><table><thead><tr><th>Invoice</th><th>Customer</th><th className="right">Amount</th><th>Due</th><th>Status</th><th /></tr></thead><tbody>{rows.map((i) => <tr key={i.id}><td><a href={`/i/${i.token}`} target="_blank">{i.number}</a></td><td><Link href={`/app/contacts/${i.contact_id}`}>{i.name}</Link></td><td className="right num">{money(i.total_cents)}</td><td style={{ whiteSpace: "nowrap" }}>{plainDay(i.due)}</td><td><Tag s={i.overdue ? "overdue" : i.status} /></td>
        <td className="right">{i.status === "sent" && <Form action={invoiceAction} className="row" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}><input type="hidden" name="id" value={i.id} /><Submit className="btn quiet sm" name="do" value="send">{i.overdue ? "Remind" : "Send"}</Submit><Submit className="btn plain sm" name="do" value="paid">Mark paid</Submit><Submit className="btn danger sm" name="do" value="void" confirm={`Void invoice ${i.number}?`}>Void</Submit></Form>}</td></tr>)}</tbody></table></div>{!rows.length && <p className="empty">No invoices here. Completing a visit creates one automatically.</p>}</section></div></>;
}
