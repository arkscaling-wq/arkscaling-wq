"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { ask, writeCampaign } from "@/lib/ai/ask";
import { requireBusiness, setPassword, type Session } from "@/lib/auth";
import { ACTIONS, TRIGGERS } from "@/lib/automations";
import { audience, cleanSegment, launch, saveCampaign, SEGMENTS } from "@/lib/campaigns";
import { mustContact, upsertLead } from "@/lib/contacts";
import { takeLead } from "@/lib/api";
import { allow, one, q } from "@/lib/db";
import { createInvoice, markPaid, sendInvoice } from "@/lib/invoices";
import { runDueJobs } from "@/lib/jobs";
import { optOut, send, sendDraft } from "@/lib/messaging";
import { book, reschedule, setStatus } from "@/lib/schedule";
import { order, receiveOrder } from "@/lib/supplies";
import { hm, isDay, isTimezone, toInstant } from "@/lib/time";
import { STAGES, type Business, type Channel, type Hours } from "@/lib/types";
import { emailOf, phoneOf, sha, slugify, str, toCents, token, UserError } from "@/lib/util";

export type State = { ok?: string; error?: string; secret?: string } | null;
type Out = string | { ok: string; secret?: string } | void;

/** Every action re-checks who is signed in and works only inside their business. */
async function run(fn: (biz: Business, s: Session) => Promise<Out>, ownerOnly = false): Promise<State> {
  const { biz, s } = await requireBusiness();
  if (ownerOnly && s.user.role === "staff") return { error: "Only the owner can change this." };
  try {
    const r = await fn(biz, s);
    revalidatePath("/app", "layout");
    return typeof r === "object" ? r : { ok: r || "Saved" };
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    if ((e as any)?.digest?.startsWith?.("NEXT_")) throw e;
    if ((e as any)?.code === "23505") return { error: "That already exists on another record." };
    console.error("action failed", e);
    return { error: "Something went wrong and nothing was saved. Try again." };
  }
}
const id = (fd: FormData, k = "id") => { const n = Number(fd.get(k)); if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new UserError("Pick one from the list."); return n; };
const opt = (fd: FormData, k: string) => { const v = fd.get(k); return v ? id(fd, k) : undefined; };
const whole = (v: unknown, lo: number, hi: number, what: string) => { const n = Number(v); if (String(v ?? "").trim() === "" || !Number.isInteger(n) || n < lo || n > hi) throw new UserError(`${what} must be a whole number from ${lo} to ${hi}.`); return n; };
const price = (v: unknown, what = "Price") => { const c = toCents(v); if (c === null) throw new UserError(`${what} should look like 120 or 120.50.`); return c; };
const soon = () => after(() => runDueJobs().then(() => {}));

// Customers and conversations
export async function addContact(_: State, fd: FormData) {
  let to = 0;
  const r = await run(async (biz) => {
    const consent = fd.get("consent") === "on";
    const x = await takeLead(biz, { name: str(fd.get("name")), phone: fd.get("phone"), email: fd.get("email"), source: str(fd.get("source")) || "Added by team", interest: str(fd.get("interest")), smsConsent: consent, emailConsent: consent, consentNote: "Recorded by team" });
    to = x.contact.id;
  });
  if (to) redirect(`/app/contacts/${to}`);
  return r;
}
export async function saveContact(_: State, fd: FormData) {
  return run(async (biz) => {
    const c = await mustContact(biz.id, id(fd)), phone = phoneOf(fd.get("phone")), email = emailOf(fd.get("email"));
    if (fd.get("phone") && !phone) throw new UserError("That phone number doesn't look right.");
    if (fd.get("email") && !email) throw new UserError("That email doesn't look right.");
    const consent = fd.get("consent") === "on", had = c.sms_consent || c.email_consent;
    await q(`update contacts set name=$2, phone=$3, email=$4, notes=$5, preferences=$6, tags=$7,
      sms_consent=case when $8 then $9 else sms_consent end, email_consent=case when $8 then $9 else email_consent end, consent_note=case when $8 then $10 else consent_note end where id=$1`,
      [c.id, str(fd.get("name"), 120), phone, email, str(fd.get("notes"), 4000), str(fd.get("preferences"), 1000), str(fd.get("tags"), 300).split(",").map((t) => t.trim()).filter(Boolean).slice(0, 12),
        !c.opted_out_at && consent !== had, consent, consent ? "Recorded by team" : "Withdrawn, recorded by team"]);
  });
}
export async function optOutContact(_: State, fd: FormData) { return run(async (biz) => { await optOut(biz, (await mustContact(biz.id, id(fd))).id, "recorded by team"); return "They won't be contacted again"; }); }
export async function sendMessage(_: State, fd: FormData) {
  return run(async (biz) => {
    const c = await mustContact(biz.id, id(fd)), body = str(fd.get("body"), 3000), channel = String(fd.get("channel")) as Channel;
    if (!body) throw new UserError("Type a message.");
    if (!["sms", "email", "web"].includes(channel)) throw new UserError("Pick how to send it.");
    // Once a person joins in, the assistant steps back until it's switched on again.
    await q("update contacts set ai_paused=true, needs_human=null, unread=false where id=$1", [c.id]);
    const m = await send(biz, c.id, { channel, body, author: "staff" });
    if (m.status === "blocked" || m.status === "failed") throw new UserError(`Not sent. ${m.error}`);
    return m.status === "not_connected" ? "Saved, but not delivered: that channel isn't connected yet" : "Sent";
  });
}
export async function toggleAi(_: State, fd: FormData) { return run(async (biz) => { const c = await mustContact(biz.id, id(fd)); await q("update contacts set ai_paused=not ai_paused where id=$1", [c.id]); return c.ai_paused ? `${biz.ai_name} is back on this conversation` : `${biz.ai_name} is paused here`; }); }
export async function resolveHuman(_: State, fd: FormData) { return run(async (biz) => { await q("update contacts set needs_human=null, unread=false where id=$1 and business_id=$2", [id(fd), biz.id]); return "Marked as handled"; }); }
export async function markRead(contactId: number) { const { biz } = await requireBusiness(); await q("update contacts set unread=false where id=$1 and business_id=$2 and unread", [contactId, biz.id]); }
export async function approveDraft(_: State, fd: FormData) { return run(async (biz) => { const b = str(fd.get("body"), 4000); if (!b) throw new UserError("The reply is empty."); await sendDraft(biz, id(fd), b); return "Reply approved"; }); }
export async function discardDraft(_: State, fd: FormData) { return run(async (biz) => { await q("delete from messages where id=$1 and business_id=$2 and status='draft'", [id(fd), biz.id]); return "Draft discarded"; }); }

// Pipeline
export async function moveDealTo(dealId: number, stage: string): Promise<State> {
  return run(async (biz) => {
    if (!(STAGES as readonly string[]).includes(stage)) throw new UserError("Unknown stage.");
    await q("update deals set stage=$3, updated_at=now(), closed_at=case when $3 in ('won','lost') then now() end where id=$1 and business_id=$2", [dealId, biz.id, stage]);
    return "Moved";
  });
}

// Calendar
export async function bookAppointment(_: State, fd: FormData) {
  return run(async (biz) => {
    const day = String(fd.get("day")), time = String(fd.get("time"));
    if (!isDay(day) || !/^\d{2}:\d{2}$/.test(time)) throw new UserError("Pick a day and time.");
    let contactId = opt(fd, "contact");
    if (!contactId) {
      if (!fd.get("name")) throw new UserError("Pick a customer, or enter a new one.");
      contactId = (await upsertLead(biz, { name: str(fd.get("name")), phone: fd.get("phone"), email: fd.get("phone"), source: "Added by team" })).contact.id;
    }
    const r = await book(biz, { contactId, serviceId: id(fd, "service"), staffId: opt(fd, "staff"), startsAt: toInstant(day, hm(time), biz.timezone), by: "staff", anyTime: true });
    soon();
    return `Booked for ${r.when}`;
  });
}
export async function moveAppointment(_: State, fd: FormData) { return run(async (biz) => `Moved to ${(await reschedule(biz, id(fd), String(fd.get("starts_at")))).when}`); }
export async function finishAppointment(_: State, fd: FormData) {
  return run(async (biz) => {
    const status = String(fd.get("status"));
    if (!["completed", "no_show", "cancelled"].includes(status)) throw new UserError("Pick what happened.");
    const a = await setStatus(biz, id(fd), status as "completed");
    soon();
    if (status !== "completed") return status === "no_show" ? "Marked as a no-show" : "Cancelled";
    if (!a.price_cents) return "Visit completed";
    const s = await one("select name from services where id=$1", [a.service_id]);
    await createInvoice(biz, { contactId: a.contact_id, appointmentId: a.id, dueDays: 7, lines: [{ description: s!.name, qty: 1, unit_cents: a.price_cents }] });
    return "Visit completed and invoice created";
  });
}

// Invoices
export async function newInvoice(_: State, fd: FormData) {
  return run(async (biz) => {
    const desc = fd.getAll("description"), qty = fd.getAll("qty"), unit = fd.getAll("price");
    const lines = desc.map((d, i) => ({ description: str(d, 200), qty: qty[i], price: unit[i] })).filter((l) => l.description).map((l) => ({ description: l.description, qty: whole(l.qty, 1, 999, "Quantity"), unit_cents: price(l.price) }));
    const inv = await createInvoice(biz, { contactId: id(fd, "contact"), lines, dueDays: whole(fd.get("due"), 0, 365, "Days until due") });
    if (fd.get("send") !== "on") return "Invoice created";
    const m = await sendInvoice(biz, inv.id);
    return m.status === "sent" ? "Invoice sent" : `Invoice created, but not delivered. ${m.error ?? "Messaging isn't connected yet."}`;
  });
}
export async function invoiceAction(_: State, fd: FormData) {
  return run(async (biz) => {
    const i = id(fd), what = fd.get("do");
    if (what === "paid") { if (!(await markPaid({ id: i, bizId: biz.id }, "recorded by team"))) throw new UserError("That invoice is already settled."); return "Marked as paid"; }
    if (what === "void") { await q("update invoices set status='void' where id=$1 and business_id=$2 and status='sent'", [i, biz.id]); await q("update alerts set read_at=now() where dedupe_key=$1 and business_id=$2", [`overdue:${i}`, biz.id]); return "Invoice voided"; }
    const m = await sendInvoice(biz, i);
    if (m.status !== "sent") throw new UserError(`Not delivered. ${m.error ?? "Messaging isn't connected yet."}`);
    return "Invoice sent";
  });
}

// Reactivation
export async function previewAudience(raw: unknown, channel: string) {
  const { biz } = await requireBusiness();
  const rows = await audience(biz, cleanSegment(raw), channel === "email" ? "email" : "sms");
  const skipped: Record<string, number> = {};
  for (const r of rows) if (r.skip) skipped[r.skip] = (skipped[r.skip] ?? 0) + 1;
  const ok = rows.filter((r) => !r.skip);
  return { count: ok.length, sample: ok.slice(0, 5).map((r) => r.name || "No name"), skipped };
}
export async function draftMessage(raw: unknown) {
  const { biz, s } = await requireBusiness();
  if (!(await allow(`write:${s.user.id}`, 30, 60))) return { error: "That's a lot of drafts. Try again in a while." };
  const seg = cleanSegment(raw);
  try { return { text: await writeCampaign(biz, SEGMENTS[seg.kind], seg.kind === "tag" ? "" : `At least ${seg.days} days since we last saw them.`) }; }
  catch (e) { console.error(e); return { error: "Claude couldn't be reached. Write your own, or try again." }; }
}
export async function createCampaign(_: State, fd: FormData) {
  return run(async (biz) => {
    let seg: unknown; try { seg = JSON.parse(String(fd.get("segment"))); } catch { throw new UserError("Pick who to message."); }
    const cid = await saveCampaign(biz, { name: str(fd.get("name")), channel: fd.get("channel") === "email" ? "email" : "sms", segment: cleanSegment(seg), message: str(fd.get("message"), 1200) });
    if (fd.get("do") !== "send") return "Draft saved";
    const n = await launch(biz, cid); soon();
    return `Going out to ${n} ${n === 1 ? "person" : "people"}`;
  }, true);
}
export async function campaignAction(_: State, fd: FormData) {
  return run(async (biz) => {
    if (fd.get("do") === "delete") { await q("delete from campaigns where id=$1 and business_id=$2 and status='draft'", [id(fd), biz.id]); return "Draft deleted"; }
    const n = await launch(biz, id(fd)); soon();
    return `Going out to ${n} ${n === 1 ? "person" : "people"}`;
  }, true);
}

// Automations
export async function saveAutomation(_: State, fd: FormData) {
  return run(async (biz) => {
    const trigger = String(fd.get("trigger")), action = String(fd.get("action")), message = str(fd.get("message"), 1200);
    if (!Object.hasOwn(TRIGGERS, trigger) || !Object.hasOwn(ACTIONS, action)) throw new UserError("Pick when it runs and what it does.");
    if (!message) throw new UserError(action === "tag" ? "Enter the tag." : "Write the message.");
    const delay = whole(fd.get("delay") || "0", 0, 1000, "Delay") * ({ minutes: 1, hours: 60, days: 1440 }[String(fd.get("unit"))] ?? 1);
    const v = [str(fd.get("name"), 120) || TRIGGERS[trigger as "no_show"].label, trigger, delay, action, fd.get("channel") === "email" ? "email" : "sms", message];
    const existing = opt(fd, "id");
    if (existing) await q("update automations set name=$3,trigger=$4,delay_min=$5,action=$6,channel=$7,message=$8 where id=$1 and business_id=$2", [existing, biz.id, ...v]);
    else await q("insert into automations(business_id,name,trigger,delay_min,action,channel,message) values ($1,$2,$3,$4,$5,$6,$7)", [biz.id, ...v]);
    return "Automation saved";
  }, true);
}
export async function automationAction(_: State, fd: FormData) {
  return run(async (biz) => {
    if (fd.get("do") === "delete") { await q("delete from automations where id=$1 and business_id=$2", [id(fd), biz.id]); return "Automation deleted"; }
    const r = await one("update automations set enabled=not enabled where id=$1 and business_id=$2 returning enabled", [id(fd), biz.id]);
    return r?.enabled ? "Switched on" : "Switched off";
  }, true);
}

// Supplies
export async function placeOrder(_: State, fd: FormData) {
  return run(async (biz) => {
    const r = await order(biz, id(fd, "item"), id(fd, "supplier"), whole(fd.get("qty"), 1, 100000, "Quantity"));
    return r.delivery === "sent" ? `Purchase order ${r.number} sent` : `Purchase order ${r.number} saved. It wasn't emailed, because ${r.delivery === "failed" ? "the email failed" : "email isn't connected yet"}.`;
  });
}
export async function supplyAction(_: State, fd: FormData) {
  return run(async (biz) => {
    switch (fd.get("do")) {
      case "receive": await receiveOrder(biz.id, id(fd)); return "Stock updated";
      case "count": await q("update items set on_hand=$3 where id=$1 and business_id=$2", [id(fd), biz.id, whole(fd.get("on_hand"), 0, 1e6, "Count")]); return "Count saved";
      case "item": await q("insert into items(business_id,name,unit,on_hand,reorder_at,reorder_qty) values ($1,$2,$3,$4,$5,$6)", [biz.id, need(fd, "name"), str(fd.get("unit"), 40) || "unit", whole(fd.get("on_hand"), 0, 1e6, "Count"), whole(fd.get("reorder_at"), 0, 1e6, "Reorder point"), whole(fd.get("reorder_qty"), 1, 1e5, "Order size")]); return "Item added";
      case "supplier": await q("insert into suppliers(business_id,name,email,lead_days,shipping_cents) values ($1,$2,$3,$4,$5)", [biz.id, need(fd, "name"), emailOf(fd.get("email")), whole(fd.get("lead_days"), 0, 365, "Delivery days"), price(fd.get("shipping") || "0", "Shipping")]); return "Supplier added";
      case "price": {
        const r = await q(`insert into supplier_prices select i.id, s.id, $4 from items i, suppliers s where i.id=$1 and s.id=$2 and i.business_id=$3 and s.business_id=$3
          on conflict (item_id,supplier_id) do update set price_cents=excluded.price_cents returning 1`, [id(fd, "item"), id(fd, "supplier"), biz.id, price(fd.get("price"))]);
        if (!r.length) throw new UserError("Pick an item and a supplier.");
        return "Price saved";
      }
    }
  });
}
const need = (fd: FormData, k: string) => { const v = str(fd.get(k), 120); if (!v) throw new UserError("Enter a name."); return v; };

// Landing pages
export async function savePage(_: State, fd: FormData) {
  return run(async (biz) => {
    if (fd.get("do") === "toggle") { await q("update pages set published=not published where id=$1 and business_id=$2", [id(fd), biz.id]); return "Updated"; }
    const headline = str(fd.get("headline"), 160), slug = slugify(str(fd.get("slug")) || headline), service = opt(fd, "service");
    if (!headline || !slug) throw new UserError("Enter a headline.");
    if (service && !(await one("select 1 from services where id=$1 and business_id=$2", [service, biz.id]))) throw new UserError("Pick a service.");
    await q("insert into pages(business_id,slug,headline,body,offer,service_id) values ($1,$2,$3,$4,$5,$6)", [biz.id, slug, headline, str(fd.get("body"), 3000), str(fd.get("offer"), 300), service ?? null]);
    return "Page published";
  }, true);
}

// Settings
export async function saveBusiness(_: State, fd: FormData) {
  return run(async (biz) => {
    const hours: Hours = {};
    for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) {
      const a = String(fd.get(`${d}_open`) ?? ""), b = String(fd.get(`${d}_close`) ?? "");
      if (!a && !b) { hours[d] = null; continue; }
      if (!/^\d\d:\d\d$/.test(a) || !/^\d\d:\d\d$/.test(b) || hm(a) >= hm(b)) throw new UserError("Opening time must be before closing time. Clear both for a closed day.");
      hours[d] = [a, b];
    }
    const tz = String(fd.get("timezone")); if (!isTimezone(tz)) throw new UserError("Pick a valid timezone.");
    const review = str(fd.get("review_url"), 300); if (review && !/^https:\/\//.test(review)) throw new UserError("The review link must start with https://");
    const alertPhone = phoneOf(fd.get("alert_phone")); if (fd.get("alert_phone") && !alertPhone) throw new UserError("The alert phone number doesn't look right.");
    await q("update businesses set name=$2,phone=$3,address=$4,about=$5,timezone=$6,hours=$7,review_url=$8,alert_phone=$9,alert_email=$10,booking_notice_min=$11 where id=$1",
      [biz.id, need(fd, "name"), str(fd.get("phone"), 40) || null, str(fd.get("address"), 300) || null, str(fd.get("about"), 3000), tz, JSON.stringify(hours), review || null, alertPhone, emailOf(fd.get("alert_email")), whole(fd.get("notice"), 0, 168, "Booking notice") * 60]);
  }, true);
}
export async function saveAssistant(_: State, fd: FormData) {
  return run(async (biz) => {
    const mode = String(fd.get("ai_mode")); if (!["auto", "draft", "off"].includes(mode)) throw new UserError("Pick how it replies.");
    await q("update businesses set ai_name=$2,ai_mode=$3,ai_tone=$4,ai_offer=$5,ai_rules=$6 where id=$1", [biz.id, str(fd.get("ai_name"), 40) || "Maya", mode, str(fd.get("ai_tone"), 200), str(fd.get("ai_offer"), 400), str(fd.get("ai_rules"), 3000)]);
  }, true);
}
export async function saveConnections(_: State, fd: FormData) {
  return run(async (biz, s) => {
    // These route messages and money, so only the agency sets them.
    if (s.user.role !== "agency") throw new UserError("Your agency manages connections.");
    const sms = phoneOf(fd.get("sms_number")), mail = emailOf(fd.get("mail_from")), acct = str(fd.get("stripe_account"), 60);
    if (fd.get("sms_number") && !sms) throw new UserError("That phone number doesn't look right.");
    if (acct && !/^acct_\w+$/.test(acct)) throw new UserError("A Stripe account ID starts with acct_");
    await q("update businesses set sms_number=$2, mail_from=$3, stripe_account=$4 where id=$1", [biz.id, sms, mail, acct || null]);
  }, true);
}
export async function serviceAction(_: State, fd: FormData) {
  return run(async (biz) => {
    if (fd.get("do") === "remove") { await q("update services set active=false where id=$1 and business_id=$2", [id(fd), biz.id]); return "Service removed"; }
    const v = [need(fd, "name"), whole(fd.get("duration"), 5, 720, "Minutes"), price(fd.get("price")), fd.get("rebook") ? whole(fd.get("rebook"), 1, 3650, "Rebook days") : null, str(fd.get("description"), 400)];
    const e = opt(fd, "id");
    if (e) await q("update services set name=$3,duration_min=$4,price_cents=$5,rebook_days=$6,description=$7 where id=$1 and business_id=$2", [e, biz.id, ...v]);
    else await q("insert into services(business_id,name,duration_min,price_cents,rebook_days,description) values ($1,$2,$3,$4,$5,$6)", [biz.id, ...v]);
    return "Service saved";
  }, true);
}
export async function staffAction(_: State, fd: FormData) {
  return run(async (biz) => {
    if (fd.get("do") === "remove") {
      if (await one("select 1 from appointments where staff_id=$1 and business_id=$2 and status='booked' and starts_at>now()", [id(fd), biz.id])) throw new UserError("They still have upcoming appointments. Move those first.");
      await q("update staff set active=false where id=$1 and business_id=$2", [id(fd), biz.id]); return "Removed";
    }
    await q("insert into staff(business_id,name,title) values ($1,$2,$3)", [biz.id, need(fd, "name"), str(fd.get("title"), 80)]);
    return "Added";
  }, true);
}
export async function newApiKey(_: State, _fd: FormData) {
  return run(async (biz) => { const k = "crm_" + token(24); await q("update businesses set api_key_hash=$2 where id=$1", [biz.id, sha(k)]); return { ok: "New key made. The old one no longer works. Copy this now, it's shown once.", secret: k }; }, true);
}
export async function changePassword(_: State, fd: FormData) {
  return run(async (_b, s) => { const p = String(fd.get("password") ?? ""); if (p.length < 10) throw new UserError("Use at least 10 characters."); await setPassword(s.user.id, p); return "Password changed"; });
}

export async function readAlerts(_: State, _fd: FormData) { return run(async (biz) => { await q("update alerts set read_at=now() where business_id=$1 and read_at is null", [biz.id]); return "Cleared"; }); }

export async function askQuestion(turns: { role: "user" | "assistant"; content: string }[]): Promise<{ answer?: string; error?: string }> {
  const { biz, s } = await requireBusiness();
  const clean = (Array.isArray(turns) ? turns : []).slice(-11).map((t) => ({ role: t.role === "assistant" ? ("assistant" as const) : ("user" as const), content: str(t.content, 4000) })).filter((t) => t.content);
  while (clean[0]?.role === "assistant") clean.shift();
  if (clean.at(-1)?.role !== "user") return { error: "Type a question." };
  if (!(await allow(`ask:${s.user.id}`, 60, 60))) return { error: "You've asked a lot this hour. Try again in a while." };
  try { const answer = await ask(biz, clean); revalidatePath("/app", "layout"); return { answer }; }
  catch (e) { console.error("ask failed", e); return { error: "Claude couldn't be reached. Try again in a minute." }; }
}
export async function contactOptions(term: string) {
  const { biz } = await requireBusiness();
  return q<{ id: number; name: string; phone: string | null }>("select id, name, phone from contacts where business_id=$1 and name ilike '%'||$2||'%' order by name limit 8", [biz.id, str(term, 60)]);
}
