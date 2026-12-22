// Sample data for trying the app. Every name, number and email here is invented (555-01xx numbers can't be dialled).
import { hashPassword } from "@/lib/auth";
import { one, q } from "@/lib/db";
import { createBusiness } from "@/lib/onboard";
import { addDays, localDay, toInstant, weekday } from "@/lib/time";
import { getBusiness } from "@/lib/contacts";
import { token } from "@/lib/util";

if (process.env.DATABASE_URL && !process.argv.includes("--yes")) { console.error("DATABASE_URL is set. Sample data is meant for the local database. Add --yes if you're sure."); process.exit(1); }
if (await one("select 1 from users limit 1")) { console.log("There is already data here, so nothing was added. Delete crm/.data to start over."); process.exit(0); }

const PW = "demo-password";
await q("insert into users(role,name,email,password_hash) values ('agency','Agency Demo','agency@example.com',$1)", [await hashPassword(PW)]);
const mk = (name: string, industry: string, ownerName: string, ownerEmail: string) => createBusiness({ name, industry, timezone: "America/New_York", ownerName, ownerEmail, password: PW });
const glow = await mk("Harbor Glow Med Spa", "med_spa", "Dana Whitlock", "owner@example.com");
await mk("Stillwater Massage", "massage", "Theo Marsh", "stillwater@example.com");
await mk("Maple Street Dental", "dental", "Dr. Ines Duarte", "maple@example.com");

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const B = glow.id, tz = "America/New_York";
await q(`update businesses set phone='(555) 555-0100', address='214 Harbor Street, Portland, ME', about='A small, physician-led med spa known for natural-looking results. Free parking behind the building.',
  ai_offer='New clients get $50 off their first HydraFacial.', ai_rules='Injectables always start with a consultation for first-time clients. We need 24 hours'' notice to cancel.', review_url='https://example.com/review' where id=$1`, [B]);
await q("update staff set name='Dr. Lena Ortiz', title='Medical director' where business_id=$1", [B]);
await q("insert into staff(business_id,name,title) values ($1,'Priya Nair','Aesthetic nurse'),($1,'Cole Bennett','Aesthetician')", [B]);
const staff = await q("select id from staff where business_id=$1 order by id", [B]);
const svc = await q("select * from services where business_id=$1 order by id", [B]);
const desc: Record<string, string> = { Consultation: "Free, no obligation.", Botox: "Typical visit price; final price depends on units.", HydraFacial: "Cleanse, exfoliate and hydrate. No downtime.", "Laser hair removal": "Price per session, small to medium area." };
for (const s of svc) await q("update services set description=$2 where id=$1", [s.id, desc[s.name] ?? ""]);
const biz = (await getBusiness(B))!;
const today = localDay(new Date(), tz);

const first = ["Amara", "Bianca", "Carla", "Devon", "Elise", "Farah", "Gwen", "Holly", "Imani", "Jade", "Kira", "Leah", "Mona", "Nadia", "Orla", "Paige", "Quinn", "Rosa", "Sofia", "Tessa", "Uma", "Vera", "Wren", "Yara", "Zoe", "Marcus", "Julian", "Omar", "Felix", "Hugo"];
const last = ["Abbott", "Brandt", "Castillo", "Dhillon", "Easton", "Fischer", "Greco", "Haddad", "Ibarra", "Jensen", "Kowalski", "Lindqvist", "Moreau", "Novak", "Okafor", "Park"];
const sources = ["Facebook ads", "Facebook ads", "Google ads", "Instagram", "Website", "Referral"];
const people: number[] = [];
for (let i = 0; i < 64; i++) {
  const name = `${first[i % 30]} ${last[(i * 5 + Math.floor(i / 30)) % 16]}`, src = pick(sources), age = i < 42 ? 60 + Math.floor(rnd() * 400) : Math.floor(rnd() * 28);
  const c = (await one<{ id: number }>(`insert into contacts(business_id,name,phone,email,source,sms_consent,email_consent,consent_note,created_at,tags) values ($1,$2,$3,$4,$5,$6,$6,$7,now()-make_interval(days=>$8,hours=>$9),$10) returning id`,
    [B, name, `+1555555${String(101 + i).padStart(4, "0")}`, `${name.toLowerCase().replace(" ", ".")}@example.com`, src, rnd() > 0.12, "Sample data", age, Math.floor(rnd() * 9), i % 11 === 0 ? ["VIP"] : []]))!;
  people.push(c.id);
}
const nextOpen = (day: string, dir: 1 | -1) => { while (!biz.hours[weekday(day)]) day = addDays(day, dir); return day; };
let inv = 1000;
async function invoice(contact: number, appt: number | null, s: any, issued: string, state: "paid" | "due" | "overdue") {
  const due = state === "overdue" ? addDays(today, -Math.floor(3 + rnd() * 20)) : addDays(issued, 14);
  await q(`insert into invoices(business_id,contact_id,appointment_id,number,token,status,lines,total_cents,issued_on,due_on,paid_at,paid_via) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [B, contact, appt, ++inv, token(18), state === "paid" ? "paid" : "sent", JSON.stringify([{ description: s.name, qty: 1, unit_cents: s.price_cents }]), s.price_cents, state === "overdue" ? addDays(due, -14) : issued, due, state === "paid" ? toInstant(issued, 1020, tz) : null, state === "paid" ? "card" : null]);
}
async function appt(contact: number, s: any, st: number, day: string, min: number, status: string, by: string, made?: Date) {
  const a = toInstant(day, min, tz);
  try {
    return (await one<{ id: number }>(`insert into appointments(business_id,contact_id,service_id,staff_id,starts_at,ends_at,status,price_cents,booked_by,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [B, contact, s.id, st, a, new Date(+a + s.duration_min * 60000), status, s.price_cents, by, made ?? new Date(Math.min(+a - 4 * 86400000, Date.now()))]))!.id;
  } catch { return null; }
}
// Past customers with a visit history, many of them gone quiet.
for (const id of people.slice(0, 42)) {
  let back = 20 + Math.floor(rnd() * 260), lastDay = "";
  for (let v = 0; v < 1 + Math.floor(rnd() * 3); v++) {
    const day = nextOpen(addDays(today, -back), -1), s = pick(svc.slice(1)), ns = rnd() < 0.08;
    const a = await appt(id, s, pick(staff).id, day, 600 + 30 * Math.floor(rnd() * 8), ns ? "no_show" : "completed", pick(["ai", "staff", "website"]));
    if (a && !ns) { await invoice(id, a, s, day, "paid"); if (day > lastDay) lastDay = day; }
    back += 40 + Math.floor(rnd() * 90);
  }
  if (lastDay) await q("update contacts set last_visit_at=$2 where id=$1", [id, toInstant(lastDay, 700, tz)]);
}
// This month's leads across the pipeline.
const stages = ["new", "new", "talking", "talking", "talking", "booked", "booked", "booked", "won", "won", "lost"];
for (const [i, id] of people.slice(42).entries()) {
  const stage = stages[i % stages.length], s = pick(svc.slice(1));
  await q(`insert into deals(business_id,contact_id,title,value_cents,stage,source,campaign,created_at,updated_at,closed_at) select $1,id,$3,$4,$5,source,case when source like '%ads' then 'Glow Season' end,created_at,created_at,case when $5='won' then now() end from contacts where id=$2`, [B, id, s.name, s.price_cents, stage]);
  if (stage === "won") { const day = nextOpen(addDays(today, -2 - i % 9), -1); const a = await appt(id, s, pick(staff).id, day, 600 + 30 * (i % 9), "completed", "ai"); if (a) { await invoice(id, a, s, day, "paid"); await q("update contacts set last_visit_at=$2 where id=$1", [id, toInstant(day, 700, tz)]); } }
}
// Today and the next two weeks, with real gaps left to fill.
const plan: [number, number, number, number][] = [[0, 0, 540, 1], [0, 0, 660, 2], [0, 0, 930, 0], [0, 1, 570, 3], [0, 1, 690, 1], [0, 1, 960, 4], [0, 2, 540, 3], [0, 2, 840, 3], [1, 0, 600, 1], [1, 0, 780, 2], [1, 1, 540, 4], [1, 2, 630, 3], [1, 2, 900, 3], [2, 0, 540, 2], [2, 1, 720, 1], [3, 2, 600, 3], [5, 0, 660, 1], [6, 1, 600, 4], [8, 0, 720, 2]];
for (const [i, [d, st, min, sv]] of plan.entries()) await appt(people[(i * 3) % 40], svc[sv], staff[st].id, nextOpen(addDays(today, d), 1), min, "booked", i % 3 ? "ai" : "staff");
for (const i of [3, 8, 15]) await invoice(people[i], null, svc[1 + (i % 4)], addDays(today, -25), "overdue");
for (const i of [5, 11]) await invoice(people[i], null, svc[2], addDays(today, -3), "due");

// Conversations.
const say = async (id: number, minsAgo: number, dir: "in" | "out", body: string, channel = "sms", author = dir === "in" ? "contact" : "ai", status = dir === "in" ? "received" : "sent", subject: string | null = null) =>
  q("insert into messages(business_id,contact_id,channel,direction,author,body,status,subject,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,now()-make_interval(secs=>$9))", [B, id, channel, dir, author, body, status, subject, minsAgo * 60]);
const L = people.slice(42);
await say(L[2], 34, "out", "Hi Orla, it's Maya at Harbor Glow Med Spa. Thanks for reaching out about Botox! Want me to find you a time this week?", "sms", "automation");
await say(L[2], 31, "in", "yes! how much is it? and is it ok if ive never had it before");
await say(L[2], 30.7, "out", "It's typically around $420, and the final price depends on units. First-timers always start with a free 30-minute consultation so you can ask anything before deciding. Would Thursday morning or Friday afternoon suit you?");
await say(L[3], 12, "in", "Hi, I had filler last week and one side feels a bit different, is that normal?");
await say(L[3], 11.8, "out", "Thanks for telling us. That's a question for the clinical team rather than me, so I've passed it to them now and someone will follow up with you directly. If anything feels urgent, please call 911.");
await q("update contacts set needs_human='Question after a recent treatment. Please call them.', unread=true where id=$1", [L[3]]);
await q("insert into alerts(business_id,kind,title,body,href) values ($1,'needs_you','A customer needs a person','Question after a recent treatment. Please call them.',$2)", [B, `/app/inbox?c=${L[3]}`]);
await say(L[4], 95, "in", "Do you have parking? Also can I move my appointment to later in the day", "web");
await say(L[4], 94.6, "out", "Yes, free parking right behind the building. For later in the day I have 3:30 PM or 5:00 PM. Which is better?", "web");
await say(L[4], 90, "in", "5 is perfect thank you", "web");
await say(L[4], 89.7, "out", "You're moved to 5:00 PM. See you then!", "web");
await say(L[7], 220, "in", "Hello, I'd like a quote for laser hair removal and to know how many sessions are usual. Thanks, Tessa", "email", "contact", "received", "Laser hair removal quote");
await say(L[7], 219, "out", "Hi Tessa,\n\nThanks for writing. Laser hair removal is $250 per session for a small to medium area. The number of sessions varies from person to person, so we confirm that at a free consultation.\n\nI have openings on Wednesday at 10:00 AM and Thursday at 2:30 PM. Would either work?\n\nMaya\nHarbor Glow Med Spa", "email", "ai", "sent", "Re: Laser hair removal quote");
await say(L[0], 1500, "in", "Transcript summary: Called to ask about HydraFacial prices and the new client offer. Asked for a text with times.", "voice");

const camp = (await one<{ id: number }>(`insert into campaigns(business_id,name,channel,segment,message,status,sent_at) values ($1,'Autumn hello','sms','{"kind":"lapsed","days":120}','Hi {{first_name}}, it''s {{assistant}} at {{business}}. It''s been a while! Want me to find you a time this month?','sent',now()-interval '20 days') returning id`, [B]))!;
for (const [i, id] of people.slice(0, 26).entries()) await q("insert into campaign_recipients(campaign_id,contact_id,status,sent_at,replied_at,booked_appointment_id) values ($1,$2,'sent',now()-interval '20 days',$3,$4)",
  [camp.id, id, i % 4 === 0 ? new Date(Date.now() - 19 * 86400000) : null, i % 8 === 0 ? (await one("select id from appointments where contact_id=$1 order by starts_at desc limit 1", [id]))?.id ?? null : null]);

const sup = await q("insert into suppliers(business_id,name,email,lead_days,shipping_cents) values ($1,'Northline Medical','orders@northline.example',2,2500),($1,'Clearwater Supply','sales@clearwater.example',5,0),($1,'Beacon Aesthetics','hello@beacon.example',1,4500) returning id", [B]);
const stockRows: [string, string, number, number, number, number[]][] = [["Nitrile gloves", "box of 100", 4, 10, 20, [1150, 1295, 990]], ["HydraFacial tips", "pack of 24", 2, 5, 6, [8900, 8450, 9400]], ["Numbing cream", "30g tube", 11, 6, 12, [1400, 1525, 1380]], ["Sharps container", "each", 3, 3, 6, [850, 700, 940]], ["Alcohol wipes", "box of 200", 22, 8, 10, [420, 460, 455]]];
for (const [n, u, h, r, qn, ps] of stockRows) { const it = (await one<{ id: number }>("insert into items(business_id,name,unit,on_hand,reorder_at,reorder_qty) values ($1,$2,$3,$4,$5,$6) returning id", [B, n, u, h, r, qn]))!; for (const [i, p] of ps.entries()) await q("insert into supplier_prices values ($1,$2,$3)", [it.id, sup[i].id, p]); }
await q("insert into pages(business_id,slug,headline,body,offer,service_id,views,leads) values ($1,'hydrafacial','Skin that looks like you slept eight hours','A 60-minute HydraFacial cleanses, exfoliates and hydrates in one visit. No downtime, so you can go straight back to your day.','New clients get $50 off their first HydraFacial.',$2,412,31)", [B, svc[3].id]);
for (let d = 1; d <= 28; d++) { await q("insert into ad_spend values ($1,$2,'Facebook ads','Glow Season',$3,$4)", [B, addDays(today, -d), 3500 + Math.floor(rnd() * 1500), 20 + Math.floor(rnd() * 20)]); await q("insert into ad_spend values ($1,$2,'Google ads','Glow Season',$3,$4)", [B, addDays(today, -d), 2500 + Math.floor(rnd() * 900), 8 + Math.floor(rnd() * 9)]); }
console.log(`Sample data added.\n  Agency login: agency@example.com\n  Owner login:  owner@example.com\n  Password:     ${PW}`);
process.exit(0);
