import { one } from "@/lib/db";
import { handToPerson } from "@/lib/ai/tools";
import { answerLater, bearer, fail } from "@/lib/api";
import { receive } from "@/lib/messaging";
import type { Business, Contact } from "@/lib/types";
import { emailOf, safeEqual, str } from "@/lib/util";

/** Postmark inbound. Point it at https://hook:<POSTMARK_INBOUND_SECRET>@your-app/api/webhooks/email */
export async function POST(req: Request) {
  const secret = process.env.POSTMARK_INBOUND_SECRET;
  const basic = /^Basic (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const given = basic ? Buffer.from(basic, "base64").toString().split(":").slice(1).join(":") : bearer(req);
  if (!secret || !given || !safeEqual(given, secret)) return fail(401, "Unauthorized");
  const m: any = await req.json();
  const to = [m.OriginalRecipient, ...(m.ToFull ?? []).map((t: any) => t.Email)].map(emailOf).filter(Boolean);
  const biz = await one<Business>("select * from businesses where mail_from = any($1)", [to]);
  const from = emailOf(m.FromFull?.Email ?? m.From);
  if (!biz || !from || from === biz.mail_from) return Response.json({ ok: true });
  const h = Object.fromEntries((m.Headers ?? []).map((x: any) => [String(x.Name).toLowerCase(), String(x.Value)]));
  // Newsletters, out-of-office replies and no-reply senders are filed without an answer, so two robots never chat.
  const robot = (h["auto-submitted"] && h["auto-submitted"] !== "no") || h["list-unsubscribe"] || h["list-id"] || /bulk|list|junk/i.test(h["precedence"] ?? "") || /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|bounce)/i.test(from);
  // An unverified sender could be impersonating a customer, so a person looks at it first.
  const verified = /^pass/i.test(h["received-spf"] ?? "");
  let c = await one<Contact>("select * from contacts where business_id=$1 and email=$2", [biz.id, from]);
  if (!c) {
    if (robot) return Response.json({ ok: true });
    c = (await one<Contact>("insert into contacts(business_id,name,email,source) values ($1,$2,$3,'Email') on conflict (business_id,email) do update set email=excluded.email returning *", [biz.id, str(m.FromFull?.Name, 120), from]))!;
    await one("insert into deals(business_id,contact_id,title,source) values ($1,$2,'New enquiry','Email')", [biz.id, c.id]);
  }
  const answer = await receive(biz, c, { channel: "email", subject: str(m.Subject, 300), body: m.StrippedTextReply || m.TextBody || "(no text)", externalId: m.MessageID });
  if (answer && !robot) {
    if (verified) answerLater(biz.id, c.id, "email");
    else await handToPerson(biz, c.id, "This email's sender couldn't be verified. Check it's really them before replying.");
  }
  return Response.json({ ok: true });
}
