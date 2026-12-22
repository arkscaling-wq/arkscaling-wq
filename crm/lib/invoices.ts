import { one, q, tx } from "./db";
import { notify } from "./alerts";
import { emit } from "./automations";
import { getBusiness, mustContact } from "./contacts";
import { send } from "./messaging";
import { addDays, localDay, plainDay } from "./time";
import type { Business } from "./types";
import { appUrl, firstName, money, token, UserError } from "./util";

export type Line = { description: string; qty: number; unit_cents: number };
export type Invoice = {
  id: number; business_id: number; contact_id: number; number: number; token: string; status: "draft" | "sent" | "paid" | "void";
  lines: Line[]; total_cents: number; issued_on: string; due_on: string; paid_at: Date | null; paid_via: string | null;
};
export const INVOICE_COLS = "i.id,i.business_id,i.contact_id,i.number,i.token,i.status,i.lines,i.total_cents,i.issued_on::text,i.due_on::text,i.paid_at,i.paid_via";

export async function createInvoice(biz: Business, o: { contactId: number; lines: Line[]; dueDays: number; appointmentId?: number }) {
  await mustContact(biz.id, o.contactId);
  const lines = o.lines.filter((l) => l.description.trim() && Number.isInteger(l.qty) && l.qty > 0 && Number.isInteger(l.unit_cents) && l.unit_cents >= 0);
  if (!lines.length) throw new UserError("Add at least one line with a description and price.");
  const today = localDay(new Date(), biz.timezone);
  return tx(async () => {
    await q("select 1 from businesses where id=$1 for update", [biz.id]); // Numbers stay sequential when two are made at once.
    return (await one<{ id: number; token: string }>(
      `insert into invoices(business_id,contact_id,appointment_id,number,token,lines,total_cents,issued_on,due_on)
       values ($1,$2,$3,(select coalesce(max(number),1000)+1 from invoices where business_id=$1),$4,$5,$6,$7,$8) returning id, token`,
      [biz.id, o.contactId, o.appointmentId ?? null, token(18), JSON.stringify(lines), lines.reduce((s, l) => s + l.qty * l.unit_cents, 0), today, addDays(today, Math.min(Math.max(o.dueDays, 0), 365))]))!;
  });
}

export async function sendInvoice(biz: Business, id: number) {
  const i = await one<Invoice>(`select ${INVOICE_COLS} from invoices i where id=$1 and business_id=$2 and status='sent'`, [id, biz.id]);
  if (!i) throw new UserError("That invoice can't be sent.");
  const c = await mustContact(biz.id, i.contact_id);
  return send(biz, c.id, {
    channel: c.email ? "email" : "sms", author: "staff", subject: `Invoice ${i.number} from ${biz.name}`,
    body: `Hi ${firstName(c.name)}, here is your invoice from ${biz.name} for ${money(i.total_cents)}, due ${plainDay(i.due_on)}: ${appUrl()}/i/${i.token}`,
  });
}

export async function markPaid(where: { id: number; bizId: number } | { token: string; account: string; cents: number }, via: string) {
  const r = "id" in where
    ? await one("update invoices set status='paid', paid_at=now(), paid_via=$3 where id=$1 and business_id=$2 and status='sent' returning id", [where.id, where.bizId, via])
    : await one(`update invoices i set status='paid', paid_at=now(), paid_via=$4 from businesses b
        where i.token=$1 and b.id=i.business_id and b.stripe_account=$2 and i.total_cents=$3 and i.status='sent' returning i.id`, [where.token, where.account, where.cents, via]);
  if (r) await q("update alerts set read_at=now() where dedupe_key=$1 and read_at is null", [`overdue:${r.id}`]);
  return !!r;
}

export const today = (biz: Business) => localDay(new Date(), biz.timezone);
/** Alerts the owner once per overdue invoice and starts any overdue automations. */
export async function sweepOverdue() {
  const rows = await q(
    `select i.id, i.number, i.total_cents, i.business_id, i.contact_id, c.name from invoices i join contacts c on c.id=i.contact_id join businesses b on b.id=i.business_id
     where i.status='sent' and i.due_on < (now() at time zone b.timezone)::date and not exists (select 1 from alerts a where a.dedupe_key='overdue:'||i.id)`);
  for (const r of rows) {
    const biz = (await getBusiness(r.business_id))!;
    await notify(biz, { kind: "overdue", title: `Invoice ${r.number} is overdue`, body: `${r.name} owes ${money(r.total_cents)}`, href: "/app/invoices?show=overdue", dedupeKey: `overdue:${r.id}` });
    await emit(biz, "invoice_overdue", { contactId: r.contact_id, invoiceId: r.id });
  }
}
