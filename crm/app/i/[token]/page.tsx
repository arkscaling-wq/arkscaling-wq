import { notFound, redirect } from "next/navigation";
import { one } from "@/lib/db";
import type { Line } from "@/lib/invoices";
import { connected, stripeCheckout } from "@/lib/providers";
import { plainDay } from "@/lib/time";
import { money } from "@/lib/util";
export const metadata = { title: { absolute: "Invoice" }, referrer: "no-referrer" as const };
const load = (t: string) => one(`select i.*, i.due_on::text due, i.issued_on::text issued, c.name customer, b.name business, b.address, b.phone, b.stripe_account from invoices i join contacts c on c.id=i.contact_id join businesses b on b.id=i.business_id where i.token=$1 and i.status<>'draft'`, [t]);
export default async function InvoicePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ paid?: string; error?: string }> }) {
  const { token } = await params, sp = await searchParams, i = await load(token); if (!i) notFound();
  async function pay() {
    "use server";
    const x = await load(token); if (!x || x.status !== "sent" || !x.stripe_account || !connected.payments()) return;
    let url = ""; try { url = await stripeCheckout(x.stripe_account, x as any, x.business); } catch (e) { console.error("checkout failed", e); }
    redirect(url || `/i/${token}?error=1`);
  }
  return <div className="pub"><div className="sheet stack-l"><div className="row between" style={{ alignItems: "flex-start" }}><div><h1 style={{ fontSize: 24 }}>{i.business}</h1><p className="small soft">{i.address}<br />{i.phone}</p></div><div className="right"><p className="strong">Invoice {i.number}</p><p className="small soft">Issued {plainDay(i.issued)}<br />Due {plainDay(i.due)}</p></div></div>
    <p>For {i.customer}</p><table><thead><tr><th>Description</th><th className="right">Qty</th><th className="right">Amount</th></tr></thead><tbody>{(i.lines as Line[]).map((l, n) => <tr key={n}><td>{l.description}</td><td className="right num">{l.qty}</td><td className="right num">{money(l.qty * l.unit_cents)}</td></tr>)}<tr className="strong"><td colSpan={2}>Total</td><td className="right num">{money(i.total_cents)}</td></tr></tbody></table>
    {i.status === "paid" ? <p className="note">Paid. Thank you!</p> : i.status === "void" ? <p className="note">This invoice was cancelled. Nothing is owed.</p> : sp.paid ? <p className="note">Thank you! Your payment is being confirmed.</p> : i.stripe_account && connected.payments() ? <form action={pay} className="noprint"><button className="btn" style={{ width: "100%" }}>Pay {money(i.total_cents)}</button></form> : <p className="note">To pay, please contact {i.business}{i.phone && ` on ${i.phone}`}.</p>}
    {sp.error && <p className="note err">The payment page couldn&rsquo;t be opened. Please try again.</p>}</div></div>;
}
