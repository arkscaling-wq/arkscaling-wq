import { middayZone, midnightZone, person, shop } from "./helpers";
import assert from "node:assert/strict";
import { test } from "node:test";
import { audience, launch, saveCampaign } from "@/lib/campaigns";
import { upsertLead } from "@/lib/contacts";
import { emit } from "@/lib/automations";
import { one, q } from "@/lib/db";
import { createInvoice, markPaid, sweepOverdue } from "@/lib/invoices";
import { runDueJobs, sweepRebook } from "@/lib/jobs";
import { isOptOut, receive, send } from "@/lib/messaging";
import { book, findSlots, gaps, reschedule, setStatus } from "@/lib/schedule";
import { order, receiveOrder, stock } from "@/lib/supplies";
import { addDays, localDay, localMinutes, nextMarketingTime, toInstant } from "@/lib/time";
import { overview, lastDays, bySource } from "@/lib/reports";
import { phoneOf, toCents } from "@/lib/util";

test("times stay right across daylight saving changes", () => {
  assert.equal(toInstant("2026-03-08", 600, "America/New_York").toISOString(), "2026-03-08T14:00:00.000Z");
  assert.equal(toInstant("2026-03-07", 600, "America/New_York").toISOString(), "2026-03-07T15:00:00.000Z");
  assert.equal(toInstant("2026-11-01", 600, "America/New_York").toISOString(), "2026-11-01T15:00:00.000Z");
  assert.equal(localDay(new Date("2026-06-02T03:00:00Z"), "America/Los_Angeles"), "2026-06-01");
});
test("marketing waits for 9am local", () => {
  const tz = "America/Chicago";
  assert.equal(nextMarketingTime(toInstant("2026-05-04", 1260, tz), tz).toISOString(), toInstant("2026-05-05", 540, tz).toISOString());
  assert.equal(nextMarketingTime(toInstant("2026-05-04", 300, tz), tz).toISOString(), toInstant("2026-05-04", 540, tz).toISOString());
  const noon = toInstant("2026-05-04", 720, tz); assert.equal(nextMarketingTime(noon, tz), noon);
});
test("phone and money parsing", () => {
  assert.equal(phoneOf("(207) 555-0123"), "+12075550123"); assert.equal(phoneOf("555"), null); assert.equal(toCents("$1,250.50"), 125050); assert.equal(toCents("-5"), null); assert.equal(toCents("12.345"), null);
});
test("a provider can't be double-booked, even by simultaneous requests", async () => {
  const { biz, services } = await shop(), a = await person(biz.id), b = await person(biz.id);
  const slot = (await findSlots(biz, services[1].id, { from: addDays(localDay(new Date(), biz.timezone), 1), days: 1 }))[0];
  const r = await Promise.allSettled([a, b].map((c) => book(biz, { contactId: c.id, serviceId: services[1].id, startsAt: slot.startsAt, by: "ai" })));
  assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await one("select count(*)::int n from appointments where business_id=$1", [biz.id]))!.n, 1);
  assert.ok(!(await findSlots(biz, services[1].id, { from: addDays(localDay(new Date(), biz.timezone), 1), days: 1 })).some((s) => s.startsAt === slot.startsAt));
});
test("customers can't book outside opening hours, staff can", async () => {
  const { biz, services } = await shop(), c = await person(biz.id), at = toInstant(addDays(localDay(new Date(), biz.timezone), 2), 1200, biz.timezone);
  await assert.rejects(book(biz, { contactId: c.id, serviceId: services[1].id, startsAt: at, by: "website" }), /taken or isn't open/);
  await book(biz, { contactId: c.id, serviceId: services[1].id, startsAt: at, by: "staff", anyTime: true });
});
test("moving an appointment can overlap its own old time; reminder follows it", async () => {
  const { biz, services } = await shop(), c = await person(biz.id), day = addDays(localDay(new Date(), biz.timezone), 3), s = services[2]; // 60 minutes
  const a = await book(biz, { contactId: c.id, serviceId: s.id, startsAt: toInstant(day, 600, biz.timezone), by: "ai" });
  await reschedule(biz, a.id, toInstant(day, 630, biz.timezone).toISOString(), c.id);
  assert.equal(localMinutes((await one("select starts_at from appointments where id=$1", [a.id]))!.starts_at, biz.timezone), 630);
  await q("update jobs set run_at=now() where business_id=$1", [biz.id]); await runDueJobs();
  const reminders = await q("select body from messages where contact_id=$1 and body like '%reminder%'", [c.id]);
  assert.equal(reminders.length, 1); assert.match(reminders[0].body, /10:30/);
});
test("one business can't touch another's customer, appointment, service or stock", async () => {
  const A = await shop(), B = await shop(), c = await person(B.biz.id), mine = await person(A.biz.id), at = toInstant(addDays(localDay(new Date(), A.biz.timezone), 2), 600, A.biz.timezone);
  await assert.rejects(book(A.biz, { contactId: c.id, serviceId: A.services[1].id, startsAt: at, by: "staff", anyTime: true }));
  await assert.rejects(book(A.biz, { contactId: mine.id, serviceId: B.services[1].id, startsAt: at, by: "staff", anyTime: true }));
  const appt = await book(B.biz, { contactId: c.id, serviceId: B.services[1].id, startsAt: at, by: "staff", anyTime: true });
  await assert.rejects(setStatus(A.biz, appt.id, "cancelled")); await assert.rejects(reschedule(A.biz, appt.id, at.toISOString()));
  await assert.rejects(createInvoice(A.biz, { contactId: c.id, dueDays: 1, lines: [{ description: "x", qty: 1, unit_cents: 1 }] }));
  const other = await person(B.biz.id); await assert.rejects(setStatus(B.biz, appt.id, "cancelled", other.id)); // Nor one customer another's.
});
test("opt-outs: keywords and plain words, on every channel, and queued messages are dropped", async () => {
  for (const s of ["STOP", "stop.", "Unsubscribe", "please stop texting me", "don't contact me again", "take me off your list"]) assert.ok(isOptOut(s), s);
  for (const s of ["can you stop by at 5?", "I want to cancel my appointment", "when does it end?"]) assert.ok(!isOptOut(s), s);
  const { biz } = await shop(), c = await person(biz.id);
  await emit(biz, "lead_created", { contactId: c.id });
  assert.equal(await receive(biz, c, { channel: "sms", body: "Stop" }), false);
  await q("update jobs set run_at=now() where business_id=$1", [biz.id]); await runDueJobs();
  assert.equal((await q("select 1 from messages where contact_id=$1 and direction='out'", [c.id])).length, 0);
  assert.equal((await send(biz, c.id, { channel: "sms", author: "staff", body: "hi" })).status, "blocked");
  // A web form can't quietly opt them back in; texting START can.
  await upsertLead(biz, { phone: c.phone, source: "x", smsConsent: true, consentNote: "form" });
  assert.equal((await send(biz, c.id, { channel: "sms", author: "campaign", marketing: true, body: "hi" })).status, "blocked");
  await receive(biz, c, { channel: "sms", body: "START" });
  assert.notEqual((await send(biz, c.id, { channel: "sms", author: "staff", body: "hi" })).status, "blocked");
});
test("texts need consent; replying to someone who texted first is fine, promoting to them isn't", async () => {
  const { biz } = await shop(), c = await person(biz.id, { sms_consent: false });
  assert.equal((await send(biz, c.id, { channel: "sms", author: "staff", body: "hi" })).status, "blocked");
  await receive(biz, c, { channel: "sms", body: "hello" });
  assert.notEqual((await send(biz, c.id, { channel: "sms", author: "ai", body: "hi" })).status, "blocked");
  assert.equal((await send(biz, c.id, { channel: "sms", author: "campaign", marketing: true, body: "sale" })).status, "blocked");
});
test("campaigns leave out the right people, send once, and credit replies and bookings", async () => {
  const { biz, services } = await shop(), old = new Date(Date.now() - 200 * 864e5);
  const yes = await person(biz.id, { last_visit_at: old }), no = await person(biz.id, { last_visit_at: old, sms_consent: false }); await person(biz.id, { last_visit_at: old, opted_out_at: new Date() }); await person(biz.id, { last_visit_at: new Date() });
  const aud = await audience(biz, { kind: "lapsed", days: 90 }, "sms");
  assert.equal(aud.length, 3); assert.deepEqual(aud.filter((a) => !a.skip).map((a) => a.id), [yes.id]); assert.equal(aud.find((a) => a.id === no.id)!.skip, "No marketing consent");
  const id = await saveCampaign(biz, { name: "t", channel: "sms", segment: { kind: "lapsed", days: 90 }, message: "Hi {{first_name}}" });
  assert.equal(await launch(biz, id), 1); await assert.rejects(launch(biz, id), /already sent/);
  await runDueJobs(); await q("update jobs set status='queued' where business_id=$1", [biz.id]); await runDueJobs(); // Even if a job somehow runs twice.
  const out = await q("select body from messages where contact_id=$1 and author='campaign'", [yes.id]);
  assert.equal(out.length, 1); assert.equal(out[0].body, "Hi Pat Reply STOP to opt out.");
  await receive(biz, yes, { channel: "sms", body: "sure" });
  await book(biz, { contactId: yes.id, serviceId: services[1].id, startsAt: (await findSlots(biz, services[1].id, { days: 3 }))[0].startsAt, by: "ai" });
  const r = (await one("select * from campaign_recipients where campaign_id=$1", [id]))!; assert.ok(r.replied_at && r.booked_appointment_id);
});
test("campaigns started at night wait for morning", async () => {
  const { biz } = await shop({ timezone: midnightZone() }), c = await person(biz.id, { last_visit_at: new Date(Date.now() - 200 * 864e5) });
  await launch(biz, await saveCampaign(biz, { name: "t", channel: "sms", segment: { kind: "lapsed", days: 90 }, message: "Hi" })); await runDueJobs();
  assert.equal((await q("select 1 from messages where contact_id=$1", [c.id])).length, 0);
  const j = (await one("select status, run_at from jobs where business_id=$1", [biz.id]))!; assert.equal(j.status, "queued"); assert.equal(Math.floor(localMinutes(j.run_at, biz.timezone) / 60), 9);
});
test("lead follow-ups stop once they reply", async () => {
  const { biz } = await shop(), a = await person(biz.id), b = await person(biz.id);
  await emit(biz, "lead_created", { contactId: a.id }); await emit(biz, "lead_created", { contactId: b.id }); await runDueJobs();
  await receive(biz, a, { channel: "sms", body: "yes please" });
  await q("update jobs set run_at=now() where business_id=$1 and status='queued'", [biz.id]);
  // Moving run_at also moves the derived lead time, so pin the reply after it.
  await q("update messages set created_at=now()+interval '1 second' where contact_id=$1 and direction='in'", [a.id]); await runDueJobs();
  const count = async (id: number) => (await q("select 1 from messages where contact_id=$1 and author='automation'", [id])).length;
  assert.equal(await count(a.id), 1); assert.equal(await count(b.id), 3);
});
test("overdue invoices alert once, clear when paid, and a wrong-amount or wrong-account payment is ignored", async () => {
  const { biz } = await shop({ stripe_account: "acct_a" }), c = await person(biz.id);
  const i = await createInvoice(biz, { contactId: c.id, dueDays: 0, lines: [{ description: "x", qty: 2, unit_cents: 5000 }] }); await sweepOverdue();
  const n = async () => (await q("select 1 from alerts where business_id=$1 and kind='overdue' and read_at is null", [biz.id])).length;
  assert.equal(await n(), 0); await q("update invoices set due_on=due_on-1 where id=$1", [i.id]); await sweepOverdue(); await sweepOverdue(); assert.equal(await n(), 1);
  assert.equal(await markPaid({ token: i.token, account: "acct_b", cents: 10000 }, "card"), false); assert.equal(await markPaid({ token: i.token, account: "acct_a", cents: 1 }, "card"), false);
  assert.equal(await markPaid({ token: i.token, account: "acct_a", cents: 10000 }, "card"), true); assert.equal(await n(), 0);
  const nums = await Promise.all([1, 2, 3].map(() => createInvoice(biz, { contactId: c.id, dueDays: 1, lines: [{ description: "x", qty: 1, unit_cents: 1 }] }))); assert.equal(new Set(nums.map((x) => x.id)).size, 3);
});
test("customers are nudged when their next visit is due, once", async () => {
  const { biz, services } = await shop(), c = await person(biz.id), botox = services[1], st = (await one("select id from staff where business_id=$1", [biz.id]))!.id, at = new Date(Date.now() - 95 * 864e5);
  await q("insert into appointments(business_id,contact_id,service_id,staff_id,starts_at,ends_at,status,price_cents) values ($1,$2,$3,$4,$5,$6,'completed',1)", [biz.id, c.id, botox.id, st, at, new Date(+at + 18e5)]);
  await sweepRebook(); await sweepRebook(); await runDueJobs();
  const m = await q("select body from messages where contact_id=$1", [c.id]); assert.equal(m.length, 1); assert.match(m[0].body, /next Botox/);
});
test("open time is measured around bookings", async () => {
  const { biz, services } = await shop(), c = await person(biz.id), day = addDays(localDay(new Date(), biz.timezone), 1);
  await book(biz, { contactId: c.id, serviceId: services[2].id, startsAt: toInstant(day, 660, biz.timezone), by: "staff" }); // 11 to 12
  assert.deepEqual((await gaps(biz, day)).map((g) => g.minutes), [120, 300]);
});
test("supplier comparison counts shipping; receiving adds stock once", async () => {
  const { biz } = await shop(), it = (await one("insert into items(business_id,name,on_hand,reorder_at,reorder_qty) values ($1,'Gloves',1,5,10) returning id", [biz.id]))!.id;
  const [x, y] = await q("insert into suppliers(business_id,name,shipping_cents) values ($1,'Cheap unit',5000),($1,'Free shipping',0) returning id", [biz.id]);
  await q("insert into supplier_prices values ($1,$2,900),($1,$3,1000)", [it, x.id, y.id]);
  assert.equal((await stock(biz.id))[0].quotes[0].name, "Free shipping");
  await order(biz, it, y.id, 10); const po = (await one("select * from purchase_orders where business_id=$1", [biz.id]))!; assert.equal(po.total_cents, 10000);
  await receiveOrder(biz.id, po.id); await assert.rejects(receiveOrder(biz.id, po.id)); assert.equal((await stock(biz.id))[0].on_hand, 11);
  await assert.rejects(order((await shop()).biz, it, y.id, 1));
});
test("dashboard numbers add up", async () => {
  const { biz, services } = await shop(), l = await upsertLead(biz, { phone: "2075550101", source: "Facebook ads" });
  await upsertLead(biz, { phone: "2075550102", source: "Google ads" }); await upsertLead(biz, { phone: "2075550101", source: "Facebook ads" });
  await q("insert into ad_spend values ($1,$2,'Facebook ads','',5000,1)", [biz.id, localDay(new Date(), biz.timezone)]);
  await book(biz, { contactId: l.contact.id, serviceId: services[1].id, startsAt: (await findSlots(biz, services[1].id, { days: 3 }))[0].startsAt, by: "ai" });
  const o = await overview(biz, lastDays(biz, 30)); assert.equal(o.leads, 2); assert.equal(o.leads_booked, 1); assert.equal(o.bookings_by_ai, 1); assert.equal(o.ad_spend_cents, 5000);
  const fb = (await bySource(biz, lastDays(biz, 30))).find((s) => s.source === "Facebook ads")!; assert.deepEqual([fb.leads, fb.booked, fb.spend_cents], [1, 1, 5000]);
});
