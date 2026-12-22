import { fail } from "@/lib/api";
import { markPaid } from "@/lib/invoices";
import { stripeSigned } from "@/lib/providers";

export async function POST(req: Request) {
  const raw = await req.text();
  if (!stripeSigned(raw, req.headers.get("stripe-signature"))) return fail(400, "Bad signature");
  const e = JSON.parse(raw), s = e.data?.object;
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(e.type) && s?.payment_status === "paid" && s.metadata?.invoice_token && e.account)
    await markPaid({ token: s.metadata.invoice_token, account: e.account, cents: s.amount_total }, "card");
  return Response.json({ ok: true });
}
