import { one, q } from "../db";
import { connected } from "../providers";
import { getBusiness, getContact } from "../contacts";
import { send } from "../messaging";
import type { Business, Channel, Message } from "../types";
import { claude, common, textOf } from "./client";
import { scriptedReply } from "./scripted";
import { customerCard, deskPrompt, deskTools, handToPerson } from "./tools";

type Turn = { role: "user" | "assistant"; content: string };

async function history(contactId: number): Promise<{ turns: Turn[]; lastIn: number }> {
  const rows = (await q<Message>(
    "select * from messages where contact_id=$1 and status not in ('draft','blocked','failed') order by id desc limit 40", [contactId])).reverse();
  const turns: Turn[] = [];
  for (const m of rows) {
    const role = m.direction === "in" ? "user" : "assistant";
    if (!turns.length && role === "assistant") turns.push({ role: "user", content: "(We contacted this customer first.)" });
    const text = (m.subject && m.channel === "email" ? `Subject: ${m.subject}\n` : "") + m.body;
    const last = turns.at(-1);
    if (last?.role === role) last.content += "\n" + text; else turns.push({ role, content: text });
  }
  return { turns, lastIn: Math.max(0, ...rows.filter((r) => r.direction === "in").map((r) => r.id)) };
}
const newestIn = async (contactId: number) => (await one<{ id: number }>("select coalesce(max(id),0)::int id from messages where contact_id=$1 and direction='in'", [contactId]))!.id;

async function compose(biz: Business, contactId: number, channel: Channel): Promise<{ text: string | null; scripted: boolean; lastIn: number }> {
  const { turns, lastIn } = await history(contactId);
  if (turns.at(-1)?.role !== "user") return { text: null, scripted: false, lastIn };
  if (!connected.ai()) {
    // The scripted stand-in is for trying the app out. With a real phone line attached, a person answers instead.
    if (connected.sms() || connected.email()) throw new Error("The AI assistant isn't connected.");
    return { text: await scriptedReply(biz, contactId, turns), scripted: true, lastIn };
  }
  const res = await claude().beta.messages.toolRunner({
    ...common, output_config: { effort: "low" }, max_iterations: 8, tools: deskTools(biz, contactId),
    system: [
      { type: "text", text: await deskPrompt(biz, "text"), cache_control: { type: "ephemeral" } },
      { type: "text", text: `${await customerCard(biz, contactId)}\nThey are writing by ${channel === "sms" ? "text message" : channel === "web" ? "website chat" : channel}.` },
    ],
    messages: turns,
  });
  if (res.stop_reason !== "end_turn") throw new Error(`The assistant stopped early (${res.stop_reason}).`);
  return { text: textOf(res) || null, scripted: false, lastIn };
}

/**
 * Answers one customer. Only one reply is composed at a time per customer, and if they send
 * another message while it's being written, it starts over with the full picture.
 */
export async function respond(bizId: number, contactId: number, channel: Channel): Promise<void> {
  const got = await one("update contacts set ai_busy_until=now()+interval '3 minutes' where id=$1 and business_id=$2 and (ai_busy_until is null or ai_busy_until<now()) returning id", [contactId, bizId]);
  if (!got) return; // Whoever is already replying will pick up the new message.
  const biz = (await getBusiness(bizId))!;
  let answered = 0;
  try {
    for (let i = 0; i < 4; i++) {
      const r = await compose(biz, contactId, channel);
      if (i < 3 && (await newestIn(contactId)) > r.lastIn) continue;
      answered = r.lastIn;
      const c = (await getContact(bizId, contactId))!;
      if (c.ai_paused) return; // A team member stepped in while this was being written.
      if (r.text) {
        const subject = channel === "email" ? (await one<{ subject: string }>("select subject from messages where contact_id=$1 and channel='email' and direction='in' order by id desc limit 1", [contactId]))?.subject : undefined;
        await send(biz, contactId, { channel, body: r.text, author: "ai", scripted: r.scripted, draft: biz.ai_mode === "draft", dedupeKey: `reply:${contactId}:${r.lastIn}`,
          subject: subject ? (/^re:/i.test(subject) ? subject : `Re: ${subject}`) : undefined });
      }
      return;
    }
  } catch (e) {
    console.error("assistant reply failed", contactId, e);
    answered = await newestIn(contactId);
    await handToPerson(biz, contactId, "The assistant couldn't answer. Please reply yourself.");
  } finally {
    await q("update contacts set ai_busy_until=null where id=$1", [contactId]);
    // A message that landed between the last check and releasing the lock still gets answered.
    if (answered && (await newestIn(contactId)) > answered) await respond(bizId, contactId, channel);
  }
}
