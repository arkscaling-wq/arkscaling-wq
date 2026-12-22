import { one, q } from "./db";
import { notify } from "./alerts";
import { emit, movedOn, TRIGGERS, type Automation, type EventPayload } from "./automations";
import { getBusiness, getContact } from "./contacts";
import { sweepOverdue } from "./invoices";
import { send } from "./messaging";
import { nextMarketingTime, when } from "./time";
import type { Business } from "./types";
import { appUrl, firstName } from "./util";

type Job = { id: number; business_id: number; kind: string; payload: any; attempts: number };
class Later extends Error { constructor(readonly at: Date) { super("later"); } }

export async function mergeFields(biz: Business, p: EventPayload): Promise<Record<string, string>> {
  const c = (await getContact(biz.id, p.contactId))!;
  const a = p.appointmentId ? await one(
    `select a.starts_at, s.name service, st.name provider from appointments a join services s on s.id=a.service_id join staff st on st.id=a.staff_id where a.id=$1 and a.business_id=$2`, [p.appointmentId, biz.id]) : undefined;
  const d = a ? undefined : await one("select title from deals where contact_id=$1 and title<>'New enquiry' order by id desc limit 1", [c.id]);
  const inv = p.invoiceId ? await one("select token from invoices where id=$1 and business_id=$2", [p.invoiceId, biz.id]) : undefined;
  return {
    first_name: firstName(c.name), business: biz.name, assistant: biz.ai_name,
    service: a?.service ?? d?.title ?? "your visit", time: a ? when(a.starts_at, biz.timezone) : "", provider: a?.provider ?? "our team",
    booking_link: `${appUrl()}/b/${biz.slug}`, invoice_link: inv ? `${appUrl()}/i/${inv.token}` : "", review_link: biz.review_url ?? "",
  };
}
export const fill = (t: string, f: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => f[k] ?? "");

async function runAutomation(biz: Business, job: Job): Promise<string> {
  const p = job.payload as EventPayload & { automationId: number };
  const r = await one<Automation>("select * from automations where id=$1 and business_id=$2 and enabled", [p.automationId, biz.id]);
  if (!r) return "skip:Automation is off";
  const c = await getContact(biz.id, p.contactId);
  if (!c) return "skip:Customer was removed";
  if (p.appointmentId && ["before_appointment", "appointment_booked"].includes(r.trigger)) {
    const a = await one("select status, starts_at, booked_by from appointments where id=$1", [p.appointmentId]);
    if (a?.status !== "booked") return "skip:Appointment is no longer booked";
    if (r.trigger === "appointment_booked" && r.action === "message" && a.booked_by === "ai") return "skip:The assistant already confirmed it in the chat";
    if (p.startsAt && +new Date(p.startsAt) !== +a.starts_at) return "skip:Appointment moved";
  }
  if (p.invoiceId && (await one("select status from invoices where id=$1", [p.invoiceId]))?.status !== "sent") return "skip:Invoice is settled";
  if (r.trigger === "lead_created" && r.delay_min > 0) {
    const j = await one<{ made: Date }>("select run_at - make_interval(mins => $2) made from jobs where id=$1", [job.id, r.delay_min]);
    if (await movedOn(c.id, j!.made)) return "skip:They already replied or booked";
  }
  if (r.action === "alert") {
    await notify(biz, { kind: "needs_you", title: r.message || r.name, body: c.name, href: `/app/contacts/${c.id}`, dedupeKey: `job:${job.id}` });
    return "Alerted you";
  }
  if (r.action === "tag") {
    await q("update contacts set tags = array(select distinct unnest(tags || $2::text[])) where id=$1", [c.id, [r.message.trim().slice(0, 40)]]);
    return "Tagged";
  }
  if (r.message.includes("{{review_link}}") && !biz.review_url) return "skip:Add your review link in Settings first";
  const marketing = TRIGGERS[r.trigger].marketing;
  const at = nextMarketingTime(new Date(), biz.timezone);
  if (marketing && at.getTime() > Date.now()) throw new Later(at);
  const m = await send(biz, c.id, { channel: r.channel, body: fill(r.message, await mergeFields(biz, p)), subject: r.name, author: "automation", marketing, dedupeKey: `job:${job.id}` });
  return m.status === "blocked" ? `skip:${m.error}` : m.status;
}

async function runCampaign(biz: Business, job: Job): Promise<string> {
  const { campaignId, contactId } = job.payload;
  const at = nextMarketingTime(new Date(), biz.timezone);
  if (at.getTime() > Date.now()) throw new Later(new Date(at.getTime() + (job.id % 600) * 1000));
  const cp = await one("select * from campaigns where id=$1 and business_id=$2", [campaignId, biz.id]);
  if (!cp || !(await getContact(biz.id, contactId))) return "skip:Campaign or customer was removed";
  const m = await send(biz, contactId, { channel: cp.channel, body: fill(cp.message, await mergeFields(biz, { contactId })), subject: cp.name, author: "campaign", marketing: true, dedupeKey: `campaign:${campaignId}:${contactId}` });
  await q("update campaign_recipients set status=$3, sent_at=case when $3 in ('sent','not_connected') then now() end where campaign_id=$1 and contact_id=$2", [campaignId, contactId, m.status]);
  return m.status === "blocked" ? `skip:${m.error}` : m.status;
}

/** Safe to call from many places at once: each job is claimed by exactly one runner, and sends are de-duplicated. */
export async function runDueJobs(limit = 50): Promise<number> {
  await q("update jobs set status='queued' where status='running' and claimed_at < now() - interval '10 minutes' and attempts < 3");
  const jobs = await q<Job>(
    `update jobs set status='running', attempts=attempts+1, claimed_at=now()
     where id in (select id from jobs where status='queued' and run_at <= now() order by run_at limit $1 for update skip locked) returning *`, [limit]);
  for (const j of jobs) {
    try {
      const biz = (await getBusiness(j.business_id))!;
      const out = j.kind === "automation" ? await runAutomation(biz, j) : j.kind === "campaign" ? await runCampaign(biz, j) : "skip:Unknown job";
      const skip = out.startsWith("skip:");
      await q("update jobs set status=$2, note=$3 where id=$1", [j.id, skip ? "skipped" : out === "failed" ? "failed" : "done", skip ? out.slice(5) : out]);
    } catch (e) {
      if (e instanceof Later) await q("update jobs set status='queued', run_at=$2, attempts=0 where id=$1", [j.id, e.at]);
      else {
        console.error("job failed", j.id, e);
        await q("update jobs set status=case when attempts<3 then 'queued' else 'failed' end, run_at=now()+interval '5 minutes', note=$2 where id=$1", [j.id, String((e as Error).message).slice(0, 300)]);
      }
    }
  }
  return jobs.length;
}

/** People whose last visit for a service is older than that service's rebooking interval, with nothing ahead in the book. */
export async function sweepRebook() {
  const due = await q(
    `select distinct on (a.contact_id) a.id, a.business_id, a.contact_id from appointments a join services s on s.id=a.service_id
     where a.status='completed' and s.rebook_days is not null
       and a.starts_at < now() - make_interval(days => s.rebook_days) and a.starts_at > now() - make_interval(days => s.rebook_days + 14)
       and not exists (select 1 from appointments n where n.contact_id=a.contact_id and n.starts_at > a.starts_at and n.status in ('booked','completed'))
     order by a.contact_id, a.starts_at desc`);
  for (const d of due) await emit((await getBusiness(d.business_id))!, "rebook_due", { contactId: d.contact_id, appointmentId: d.id });
}

export async function sweepStock() {
  for (const i of await q("select * from items where on_hand <= reorder_at and reorder_at > 0")) {
    const pending = await one(`select 1 from purchase_orders where business_id=$1 and status='ordered' and lines @> $2::jsonb`, [i.business_id, JSON.stringify([{ itemId: i.id }])]);
    if (!pending) await notify((await getBusiness(i.business_id))!, { kind: "low_stock", title: `${i.name} is running low (${i.on_hand} left)`, href: "/app/supplies", dedupeKey: `stock:${i.id}:${new Date().toISOString().slice(0, 7)}` });
  }
}

const g = globalThis as unknown as { __tick?: Promise<unknown> };
/** The heartbeat, once a minute. */
export function tick() {
  return (g.__tick ??= (async () => {
    await sweepOverdue(); await sweepRebook(); await sweepStock();
    while ((await runDueJobs()) === 50);
    await q("delete from sessions where expires_at < now()");
  })().finally(() => { g.__tick = undefined; }));
}
