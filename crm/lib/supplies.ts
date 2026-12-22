import { one, q, tx } from "./db";
import { sendEmail } from "./providers";
import type { Business } from "./types";
import { money, UserError } from "./util";

export type Quote = { supplierId: number; name: string; leadDays: number; unitCents: number; shippingCents: number; totalCents: number };
export type Item = { id: number; name: string; unit: string; on_hand: number; reorder_at: number; reorder_qty: number; quotes: Quote[]; onOrder: number };

/** Items with every supplier's landed cost (price x quantity + shipping), cheapest first. */
export async function stock(bizId: number): Promise<Item[]> {
  const [items, prices, pos] = await Promise.all([
    q("select * from items where business_id=$1 order by (on_hand<=reorder_at) desc, name", [bizId]),
    q("select p.*, s.name, s.lead_days, s.shipping_cents from supplier_prices p join suppliers s on s.id=p.supplier_id where s.business_id=$1", [bizId]),
    q("select lines from purchase_orders where business_id=$1 and status='ordered'", [bizId]),
  ]);
  return items.map((i) => ({
    ...(i as any),
    onOrder: pos.flatMap((p) => p.lines).filter((l: any) => l.itemId === i.id).reduce((s: number, l: any) => s + l.qty, 0),
    quotes: prices.filter((p) => p.item_id === i.id)
      .map((p) => ({ supplierId: p.supplier_id, name: p.name, leadDays: p.lead_days, unitCents: p.price_cents, shippingCents: p.shipping_cents, totalCents: p.price_cents * i.reorder_qty + p.shipping_cents }))
      .sort((a, b) => a.totalCents - b.totalCents || a.leadDays - b.leadDays),
  }));
}

export async function order(biz: Business, itemId: number, supplierId: number, qty: number) {
  if (!Number.isInteger(qty) || qty < 1 || qty > 100_000) throw new UserError("Enter a quantity.");
  const r = await one(`select i.name, i.unit, p.price_cents, s.name supplier, s.email, s.shipping_cents from items i join supplier_prices p on p.item_id=i.id join suppliers s on s.id=p.supplier_id
    where i.id=$1 and s.id=$2 and i.business_id=$3 and s.business_id=$3`, [itemId, supplierId, biz.id]);
  if (!r) throw new UserError("That supplier has no price for this item.");
  const total = r.price_cents * qty + r.shipping_cents;
  const po = await tx(async () => {
    await q("select 1 from businesses where id=$1 for update", [biz.id]);
    return (await one<{ id: number; number: number }>(`insert into purchase_orders(business_id,supplier_id,number,lines,shipping_cents,total_cents)
      values ($1,$2,(select coalesce(max(number),100)+1 from purchase_orders where business_id=$1),$3,$4,$5) returning id, number`,
      [biz.id, supplierId, JSON.stringify([{ itemId, name: r.name, qty, unit_cents: r.price_cents }]), r.shipping_cents, total]))!;
  });
  const sent = r.email ? await sendEmail(biz.mail_from, biz.name, r.email, `Purchase order ${po.number} from ${biz.name}`,
    `Purchase order ${po.number}\n\n${qty} x ${r.name} (${r.unit}) at ${money(r.price_cents)}\nShipping ${money(r.shipping_cents)}\nTotal ${money(total)}\n\nDeliver to:\n${biz.name}\n${biz.address ?? ""}\n\nPlease reply to confirm.`)
    : { status: "not_connected" as const };
  await q("update purchase_orders set delivery=$2 where id=$1", [po.id, sent.status]);
  await q("update alerts set read_at=now() where business_id=$1 and dedupe_key like $2 and read_at is null", [biz.id, `stock:${itemId}:%`]);
  return { number: po.number, delivery: sent.status };
}

export async function receiveOrder(bizId: number, id: number) {
  await tx(async () => {
    const po = await one("update purchase_orders set status='received', received_at=now() where id=$1 and business_id=$2 and status='ordered' returning lines", [id, bizId]);
    if (!po) throw new UserError("That order was already received.");
    for (const l of po.lines) await q("update items set on_hand=on_hand+$3 where id=$1 and business_id=$2", [l.itemId, bizId, l.qty]);
  });
}
