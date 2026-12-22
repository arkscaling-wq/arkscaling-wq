import { one } from "@/lib/db";
import { answerLater } from "@/lib/api";
import { receive } from "@/lib/messaging";
import { twilioSigned } from "@/lib/providers";
import type { Business, Contact } from "@/lib/types";
import { phoneOf } from "@/lib/util";

export async function POST(req: Request) {
  const p = Object.fromEntries([...(await req.formData())].map(([k, v]) => [k, String(v)]));
  if (!twilioSigned("/api/webhooks/twilio", p, req.headers.get("x-twilio-signature"))) return new Response("Bad signature", { status: 403 });
  const biz = await one<Business>("select * from businesses where sms_number=$1", [p.To]);
  const from = phoneOf(p.From);
  if (biz && from) {
    let c = await one<Contact>("select * from contacts where business_id=$1 and phone=$2", [biz.id, from]);
    if (!c) {
      c = (await one<Contact>("insert into contacts(business_id,phone,source) values ($1,$2,'Text message') on conflict (business_id,phone) do update set phone=excluded.phone returning *", [biz.id, from]))!;
      await one("insert into deals(business_id,contact_id,title,source) values ($1,$2,'New enquiry','Text message')", [biz.id, c.id]);
    }
    const body = p.Body?.trim() || (Number(p.NumMedia) > 0 ? "(sent a picture)" : "");
    if (await receive(biz, c, { channel: "sms", body, externalId: p.MessageSid })) answerLater(biz.id, c.id, "sms");
  }
  return new Response("<Response/>", { headers: { "Content-Type": "text/xml" } });
}
