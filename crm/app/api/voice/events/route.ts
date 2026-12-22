import { one, q } from "@/lib/db";
import { emit } from "@/lib/automations";
import { fail, jobsLater } from "@/lib/api";
import { receive } from "@/lib/messaging";
import { retellSigned } from "@/lib/providers";
import type { Business, Contact } from "@/lib/types";
import { phoneOf } from "@/lib/util";

/** Retell call webhook: files each call in the customer's conversation and texts back anyone who didn't get through. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!retellSigned(raw, req.headers.get("x-retell-signature"))) return fail(401, "Bad signature");
  const { event, call } = JSON.parse(raw);
  if (event !== "call_analyzed" || call?.direction === "outbound") return new Response(null, { status: 204 });
  const biz = await one<Business>("select * from businesses where sms_number=$1 or phone=$1", [call.to_number]);
  const from = phoneOf(call.from_number);
  if (!biz || !from) return new Response(null, { status: 204 });
  const c = (await one<Contact>("insert into contacts(business_id,phone,source) values ($1,$2,'Phone call') on conflict (business_id,phone) do update set phone=excluded.phone returning *", [biz.id, from]))!;
  if (!(await one("select 1 from deals where contact_id=$1", [c.id]))) await q("insert into deals(business_id,contact_id,title,source) values ($1,$2,'New enquiry','Phone call')", [biz.id, c.id]);
  const secs = Math.round((call.duration_ms ?? 0) / 1000);
  const missed = secs < 10 || /^(dial_|error_|concurrency_|no_)/.test(call.disconnection_reason ?? "");
  await receive(biz, c, { channel: "voice", externalId: call.call_id, body: missed ? "Missed call" : `Phone call, ${Math.floor(secs / 60)}m ${secs % 60}s. ${call.call_analysis?.call_summary ?? ""}\n\n${call.transcript ?? ""}`.trim() });
  if (missed) await emit(biz, "missed_call", { contactId: c.id, key: call.call_id });
  jobsLater();
  return new Response(null, { status: 204 });
}
