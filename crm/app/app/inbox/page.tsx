import Link from "next/link";
import { Form, Submit } from "@/components/form";
import { requireBusiness } from "@/lib/auth";
import { getContact } from "@/lib/contacts";
import { one, q } from "@/lib/db";
import { ago, when } from "@/lib/time";
import type { Message } from "@/lib/types";
import { money, showPhone } from "@/lib/util";
import { approveDraft, discardDraft, resolveHuman, sendMessage, toggleAi } from "../actions";
import { Live } from "./client";
export const metadata = { title: "Inbox" };

const CH: Record<string, string> = { sms: "Text", email: "Email", web: "Website chat", voice: "Phone call", social: "Social" };
const BY: Record<string, string> = { staff: "Your team", automation: "Automation", campaign: "Campaign" };
const ST: Record<string, string> = { not_connected: "Not delivered: not connected yet", blocked: "Not sent", failed: "Failed to send", sending: "Sending" };
export default async function Inbox({ searchParams }: { searchParams: Promise<{ c?: string; show?: string }> }) {
  const { biz } = await requireBusiness(), sp = await searchParams, waiting = sp.show === "waiting";
  const threads = await q(
    `select c.id, c.name, c.phone, c.email, c.unread, c.needs_human, m.body, m.direction, m.channel, m.created_at, m.status from contacts c
     join lateral (select * from messages where contact_id=c.id order by id desc limit 1) m on true
     where c.business_id=$1 and (not $2 or c.needs_human is not null or c.unread or m.status='draft') order by (c.needs_human is not null) desc, m.created_at desc limit 100`, [biz.id, waiting]);
  const c = Number(sp.c) ? await getContact(biz.id, Number(sp.c)) : undefined;
  const msgs = c ? (await q<Message>("select * from messages where contact_id=$1 order by created_at desc, id desc limit 200", [c.id])).reverse() : [];
  const next = c ? await one("select a.starts_at, s.name from appointments a join services s on s.id=a.service_id where contact_id=$1 and a.status='booked' and starts_at>now() order by starts_at limit 1", [c.id]) : null;
  const spent = c ? (await one("select coalesce(sum(total_cents),0)::int n from invoices where contact_id=$1 and status='paid'", [c.id]))!.n : 0;
  const lastCh = msgs.findLast((m) => m.direction === "in" && m.channel !== "voice")?.channel ?? (c?.phone ? "sms" : "email");
  const label = (x: Record<string, any>) => x.name || showPhone(x.phone) || x.email || "Website visitor";
  return <>
    <div className="head"><h1>Inbox</h1><div className="seg"><Link href="/app/inbox" aria-current={!waiting || undefined}>Everything</Link><Link href="/app/inbox?show=waiting" aria-current={waiting || undefined}>Waiting on you</Link></div></div>
    <div className={`inbox ${c ? "open" : ""}`}>
      <div className="threads">{threads.map((t) => <Link key={t.id} href={`/app/inbox?c=${t.id}${waiting ? "&show=waiting" : ""}`} aria-current={t.id === c?.id || undefined}>
        <div className="row between" style={{ flexWrap: "nowrap" }}><span className={t.unread || t.needs_human ? "strong" : ""}>{label(t)}</span><span className="small soft" style={{ whiteSpace: "nowrap" }}>{ago(t.created_at)}</span></div>
        <p className="small soft">{t.direction === "out" && "You: "}{t.body}</p>{t.needs_human ? <span className="tag rasp">Needs a person</span> : t.status === "draft" ? <span className="tag gold">Draft to approve</span> : t.unread ? <span className="tag gold">New</span> : null}</Link>)}
        {!threads.length && <p className="empty" style={{ padding: 16 }}>{waiting ? "You're all caught up." : "No conversations yet. Texts, emails, website chats and calls all land here."}</p>}</div>
      {c ? <div className="convo">
        <div className="convo-top row between"><div><Link className="only-s small" href="/app/inbox">Back to inbox</Link><h2><Link href={`/app/contacts/${c.id}`} style={{ color: "inherit" }}>{label(c)}</Link></h2></div>
          <Form action={toggleAi} quiet><input type="hidden" name="id" value={c.id} /><Submit className="btn quiet sm">{c.ai_paused ? `Let ${biz.ai_name} reply` : `Pause ${biz.ai_name}`}</Submit></Form></div>
        {c.needs_human && <div className="note err row between" style={{ borderRadius: 0 }}><span>{c.needs_human}</span><Form action={resolveHuman} quiet><input type="hidden" name="id" value={c.id} /><Submit className="btn quiet sm">Mark as handled</Submit></Form></div>}
        <div className="bubbles">{msgs.map((m) => m.status === "draft" ? <div key={m.id} className="bub out draft"><Form action={approveDraft} className="stack" quiet><input type="hidden" name="id" value={m.id} /><label className="f">{biz.ai_name}&rsquo;s suggested reply<textarea name="body" defaultValue={m.body} rows={4} /></label><div className="row"><Submit className="btn sm">Send this reply</Submit></div></Form><Form action={discardDraft} quiet><input type="hidden" name="id" value={m.id} /><Submit className="btn danger sm">Discard</Submit></Form></div>
          : <div key={m.id} className={`bub ${m.direction}`}><div className="b">{m.subject && <div className="strong">{m.subject}</div>}{m.body}</div><p className="m">{m.direction === "out" && `${BY[m.author] ?? biz.ai_name}, `}{CH[m.channel]}, {when(m.created_at, biz.timezone)}{m.scripted && ". Scripted, not AI"}{ST[m.status] && <span className={m.status === "not_connected" ? "" : "bad"}>. {ST[m.status]}{m.status === "blocked" && m.error ? `: ${m.error}` : ""}</span>}</p></div>)}<Live contactId={c.id} last={msgs.at(-1)?.id ?? 0} /></div>
        <Form action={sendMessage} reset quiet className="composer stack"><input type="hidden" name="id" value={c.id} /><label className="sr" htmlFor="body">Message</label><textarea id="body" name="body" rows={2} style={{ minHeight: 60 }} placeholder={`Reply yourself. ${biz.ai_name} pauses when you do.`} required />
          <div className="row between"><label className="row small">Send by <select name="channel" defaultValue={lastCh} key={lastCh} style={{ width: "auto", minHeight: 36, padding: "4px 8px" }}>{c.phone && <option value="sms">Text</option>}{c.email && <option value="email">Email</option>}{lastCh === "web" && <option value="web">Website chat</option>}</select></label><Submit>Send</Submit></div></Form>
      </div> : <div className="convo hide-s" style={{ justifyContent: "center", alignItems: "center" }}><p className="soft">Pick a conversation.</p><Live last={0} /></div>}
      {c && <aside className="side stack"><h3>About them</h3><p className="small pre">{[showPhone(c.phone), c.email].filter(Boolean).join("\n") || "No contact details yet"}</p><p className="small"><span className="soft">Came from</span><br />{c.source}</p><p className="small"><span className="soft">Spent so far</span><br />{money(spent)}</p><p className="small"><span className="soft">Next visit</span><br />{next ? `${next.name}, ${when(next.starts_at, biz.timezone)}` : "None booked"}</p>{c.preferences && <p className="small pre"><span className="soft">Prefers</span><br />{c.preferences}</p>}<div className="row"><Link className="btn quiet sm" href={`/app/calendar?book=${c.id}`}>Book a visit</Link></div></aside>}
    </div></>;
}
