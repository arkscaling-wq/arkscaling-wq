import { one } from "@/lib/db";
import { customerCard, deskActions, guarded } from "@/lib/ai/tools";
import { bearer, businessByKey, fail, jobsLater } from "@/lib/api";
import type { Contact } from "@/lib/types";
import { phoneOf } from "@/lib/util";

/** The voice agent's hands. Same rules and same calendar as the texting assistant; the caller is identified by their number. */
export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const biz = await businessByKey(bearer(req));
  if (!biz) return fail(401, "Unauthorized");
  const { action } = await params;
  const body: any = await req.json().catch(() => ({}));
  const phone = phoneOf(body.call?.direction === "outbound" ? body.call?.to_number : body.call?.from_number);
  if (!phone) return Response.json({ result: "The caller's number is hidden, so nothing can be booked automatically. Take their name and number and say the team will call back." });
  const c = (await one<Contact>("insert into contacts(business_id,phone,source) values ($1,$2,'Phone call') on conflict (business_id,phone) do update set phone=excluded.phone returning *", [biz.id, phone]))!;
  if (action === "customer") return Response.json({ result: await customerCard(biz, c.id) });
  const all = deskActions(biz, c.id, "voice");
  if (!Object.hasOwn(all, action)) return fail(404, "No such action");
  const tool = all[action as keyof typeof all];
  const args = tool.schema.safeParse(body.args ?? {});
  if (!args.success) return Response.json({ result: `Those details weren't usable: ${args.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` });
  const result = await guarded(() => (tool.run as any)(args.data));
  jobsLater();
  return Response.json({ result });
}
