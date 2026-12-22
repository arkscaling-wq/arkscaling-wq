import { allow, one, q } from "@/lib/db";
import { answerLater, clientIp, fail } from "@/lib/api";
import { businessBySlug } from "@/lib/contacts";
import { receive } from "@/lib/messaging";
import type { Business, Contact } from "@/lib/types";
import { sha, token } from "@/lib/util";

type Ctx = { params: Promise<{ slug: string }> };
const visitor = (biz: Business, t: string | null) => t ? one<Contact>("select * from contacts where business_id=$1 and web_token_hash=$2", [biz.id, sha(t)]) : undefined;

export async function GET(req: Request, { params }: Ctx) {
  const biz = await businessBySlug((await params).slug);
  const c = biz && (await visitor(biz, req.headers.get("x-visitor")));
  if (!c) return Response.json({ messages: [] });
  const messages = await q("select id, direction, author, body from messages where contact_id=$1 and channel='web' and status in ('received','sent') order by id desc limit 60", [c.id]);
  const typing = !!(await one("select 1 from contacts where id=$1 and ai_busy_until>now()", [c.id]));
  return Response.json({ messages: messages.reverse(), typing });
}

/** Website visitors always get their own record. Typing a known customer's number in chat never opens that customer's file. */
export async function POST(req: Request, { params }: Ctx) {
  const biz = await businessBySlug((await params).slug);
  if (!biz) return fail(404, "Not found");
  const b: any = await req.json().catch(() => null);
  const text = String(b?.text ?? "").trim().slice(0, 1500);
  if (!text) return fail(400, "Type a message.");
  let t = req.headers.get("x-visitor"), c = await visitor(biz, t);
  if (!c) {
    if (!(await allow(`chat:${biz.id}:${clientIp(req.headers)}`, 10, 60)) || !(await allow(`chat:${biz.id}`, 200, 60))) return fail(429, "Too many new chats right now. Please call us instead.");
    t = token(24);
    c = (await one<Contact>("insert into contacts(business_id,name,source,web_token_hash) values ($1,'','Website chat',$2) returning *", [biz.id, sha(t)]))!;
    await q("insert into deals(business_id,contact_id,title,source) values ($1,$2,'New enquiry','Website chat')", [biz.id, c.id]);
  }
  if (await receive(biz, c, { channel: "web", body: text })) answerLater(biz.id, c.id, "web");
  return Response.json({ visitor: t });
}
