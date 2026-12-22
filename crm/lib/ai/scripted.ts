import { one } from "../db";
import { findSlots, pickSlots, services } from "../schedule";
import type { Business, Service } from "../types";
import { firstName, money } from "../util";
import { deskActions, guarded } from "./tools";

/**
 * A keyword-matching stand-in so the app can be tried before Claude is connected.
 * It really checks the calendar and really books, but it does not understand language. The inbox labels it "Scripted".
 */
export async function scriptedReply(biz: Business, contactId: number, turns: { role: string; content: string }[]): Promise<string> {
  const said = turns.at(-1)!.content.toLowerCase(), prev = turns.findLast((t) => t.role === "assistant")?.content ?? "";
  const act = deskActions(biz, contactId, "ai"), menu = await services(biz.id);
  const all = turns.map((t) => t.content).join("\n").toLowerCase();
  const c = await one("select name from contacts where id=$1", [contactId]);
  const deal = await one("select title from deals where contact_id=$1 order by id desc limit 1", [contactId]);
  const match = (text: string) => menu.find((s) => s.name.toLowerCase().split(/\W+/).some((w) => w.length > 3 && text.includes(w)));
  const svc: Service | undefined = match(said) ?? match(String(deal?.title ?? "").toLowerCase()) ?? match(all) ?? menu[0];
  if (!svc) return "Thanks for your message! One of the team will get back to you shortly.";

  if (/\b(person|human|manager|refund|complain|pregnan|medication|allerg|pain|swell|side effect)/.test(said)) {
    await guarded(() => act.hand_to_person.run({ reason: "Asked something the assistant shouldn't answer." }));
    return "That's one for the team, so I've passed it on and someone will follow up with you directly.";
  }
  const options = pickSlots(await findSlots(biz, svc.id, { days: 7 }), biz.timezone, 2);
  const offered = /1\) /.test(prev);
  const n = /\b(1|first|one)\b/.test(said) ? 0 : /\b(2|second|two)\b/.test(said) ? 1 : -1;
  if (offered && n >= 0 && options[n] && prev.includes(options[n].label)) {
    const out = await guarded(() => act.book_appointment.run({ service_id: svc.id, starts_at: options[n].startsAt }));
    return out.startsWith("Booked") ? `Done! You're in for ${svc.name}, ${options[n].label} with ${options[n].staffName}. See you then.` : "That one just went. Want me to look for another time?";
  }
  const hi = c?.name ? `Hi ${firstName(c.name)}! ` : "Hi! ";
  const price = /\b(price|cost|how much|\$|expensive)/.test(said) ? `${svc.name} is ${money(svc.price_cents)} and takes about ${svc.duration_min} minutes. ` : "";
  if (!options.length) return `${hi}${price}We're fully booked for ${svc.name} this week. Shall I have someone call you with the next opening?`;
  return `${prev ? "" : hi}${price}For ${svc.name} I have:\n${options.map((s, i) => `${i + 1}) ${s.label}`).join("\n")}\nWhich works better?`;
}
