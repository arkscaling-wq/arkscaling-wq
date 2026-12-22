import { z } from "zod";
import { bearer, businessByKey, fail } from "@/lib/api";
import { q, tx } from "@/lib/db";
import { isDay } from "@/lib/time";

const Row = z.object({ day: z.string().refine(isDay, "Use YYYY-MM-DD"), source: z.string().min(1).max(60), campaign: z.string().max(120).default(""), spend: z.number().min(0).max(1e6), clicks: z.number().int().min(0).default(0) });
/** Daily ad spend per source. Resending a day replaces it. */
export async function POST(req: Request) {
  const biz = await businessByKey(bearer(req));
  if (!biz) return fail(401, "Unauthorized");
  const p = z.object({ rows: z.array(Row).min(1).max(1000) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return fail(422, p.error.issues[0].message);
  await tx(async () => { for (const r of p.data.rows) await q("insert into ad_spend values ($1,$2,$3,$4,$5,$6) on conflict (business_id,day,source,campaign) do update set spend_cents=excluded.spend_cents, clicks=excluded.clicks", [biz.id, r.day, r.source, r.campaign, Math.round(r.spend * 100), r.clicks]); });
  return Response.json({ saved: p.data.rows.length });
}
