import { one, q } from "./db";
import type { Business } from "./types";

export const TRIGGERS = {
  lead_created: { label: "A new lead comes in", marketing: false },
  appointment_booked: { label: "An appointment is booked", marketing: false },
  before_appointment: { label: "An appointment is coming up", marketing: false },
  appointment_completed: { label: "A visit is completed", marketing: true },
  no_show: { label: "Someone doesn't show up", marketing: false },
  rebook_due: { label: "A customer is due for their next visit", marketing: true },
  missed_call: { label: "A call is missed", marketing: false },
  invoice_overdue: { label: "An invoice goes overdue", marketing: false },
} as const;
export type Trigger = keyof typeof TRIGGERS;
export const ACTIONS = { message: "Send a message", alert: "Alert me", tag: "Add a tag" } as const;
export const MERGE_FIELDS = ["first_name", "business", "assistant", "service", "time", "provider", "booking_link", "invoice_link", "review_link"];

export type Automation = { id: number; business_id: number; name: string; trigger: Trigger; delay_min: number; action: keyof typeof ACTIONS; channel: "sms" | "email"; message: string; enabled: boolean };
export type EventPayload = { contactId: number; appointmentId?: number; invoiceId?: number; startsAt?: string; key?: string };

/** Queue every switched-on automation for this event. The job runner sends them when due. */
export async function emit(biz: Business, trigger: Trigger, p: EventPayload) {
  const rules = await q<Automation>("select * from automations where business_id=$1 and trigger=$2 and enabled", [biz.id, trigger]);
  for (const r of rules) {
    const runAt = trigger === "before_appointment" ? new Date(+new Date(p.startsAt!) - r.delay_min * 60_000) : new Date(Date.now() + r.delay_min * 60_000);
    if (trigger === "before_appointment" && runAt.getTime() < Date.now()) continue; // Booked inside the reminder window.
    const ref = p.key ?? (p.appointmentId ? `a${p.appointmentId}${p.startsAt ?? ""}` : p.invoiceId ? `i${p.invoiceId}` : `c${p.contactId}:${Date.now()}`);
    await q("insert into jobs(business_id,kind,payload,run_at,dedupe_key) values ($1,'automation',$2,$3,$4) on conflict (dedupe_key) do nothing",
      [biz.id, JSON.stringify({ ...p, automationId: r.id }), runAt, `auto:${r.id}:${trigger}:${ref}`]);
  }
}

export const DEFAULT_AUTOMATIONS: Omit<Automation, "id" | "business_id" | "enabled">[] = [
  { name: "Instant reply to new leads", trigger: "lead_created", delay_min: 0, action: "message", channel: "sms", message: "Hi {{first_name}}, it's {{assistant}} at {{business}}. Thanks for reaching out about {{service}}! Want me to find you a time this week?" },
  { name: "Second nudge, next day", trigger: "lead_created", delay_min: 1440, action: "message", channel: "sms", message: "Hi {{first_name}}, still happy to get you in for {{service}}. Mornings or afternoons better? You can also pick a time here: {{booking_link}}" },
  { name: "Last nudge, day four", trigger: "lead_created", delay_min: 5760, action: "message", channel: "sms", message: "Hi {{first_name}}, I'll stop nudging after this one. If you'd still like to come in, just reply with a day that suits. {{assistant}}, {{business}}" },
  { name: "Booking confirmation", trigger: "appointment_booked", delay_min: 0, action: "message", channel: "sms", message: "You're booked, {{first_name}}: {{service}} with {{provider}}, {{time}}. Reply here if you need to change it." },
  { name: "Reminder, day before", trigger: "before_appointment", delay_min: 1440, action: "message", channel: "sms", message: "Hi {{first_name}}, a reminder of your {{service}} {{time}}. Reply C to confirm, or tell me if you need another time." },
  { name: "Win back a no-show", trigger: "no_show", delay_min: 30, action: "message", channel: "sms", message: "Hi {{first_name}}, we missed you today. No problem at all. Want me to find another time for your {{service}}?" },
  { name: "Ask for a review", trigger: "appointment_completed", delay_min: 180, action: "message", channel: "sms", message: "Thanks for coming in today, {{first_name}}. If you have a minute, a review helps us a lot: {{review_link}}" },
  { name: "Time for your next visit", trigger: "rebook_due", delay_min: 0, action: "message", channel: "sms", message: "Hi {{first_name}}, it's about time for your next {{service}}. Shall I find you a spot with {{provider}}?" },
  { name: "Text back missed calls", trigger: "missed_call", delay_min: 0, action: "message", channel: "sms", message: "Sorry we missed your call! This is {{assistant}} at {{business}}. How can I help?" },
  { name: "Overdue invoice reminder", trigger: "invoice_overdue", delay_min: 0, action: "message", channel: "sms", message: "Hi {{first_name}}, a quick note that your invoice from {{business}} is past due. You can view and pay it here: {{invoice_link}}" },
];
export async function installDefaults(bizId: number) {
  for (const a of DEFAULT_AUTOMATIONS)
    await q("insert into automations(business_id,name,trigger,delay_min,action,channel,message) values ($1,$2,$3,$4,$5,$6,$7)", [bizId, a.name, a.trigger, a.delay_min, a.action, a.channel, a.message]);
}
/** Have they already replied or booked since this lead came in? Then a nudge would be annoying. */
export async function movedOn(contactId: number, since: Date) {
  return !!(await one(`select 1 where exists(select 1 from messages where contact_id=$1 and direction='in' and created_at >= $2)
    or exists(select 1 from appointments where contact_id=$1 and created_at >= $2)`, [contactId, since]));
}
