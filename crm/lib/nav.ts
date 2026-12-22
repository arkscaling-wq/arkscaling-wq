import { one } from "./db";
import type { Business } from "./types";
export async function navFor(biz: Business) {
  const n = (await one<{ inbox: number; overdue: number }>(`select
    (select count(*) from contacts c where business_id=$1 and (needs_human is not null or unread or exists(select 1 from messages m where m.contact_id=c.id and m.status='draft')))::int inbox,
    (select count(*) from invoices where business_id=$1 and status='sent' and due_on < (now() at time zone $2)::date)::int overdue`, [biz.id, biz.timezone]))!;
  const has = (m: string) => biz.modules.includes(m);
  return [
    { href: "/app", label: "Today" }, { href: "/app/inbox", label: "Inbox", count: n.inbox }, { href: "/app/calendar", label: "Calendar" }, { href: "/app/pipeline", label: "Pipeline" },
    { href: "/app/contacts", label: "Customers" }, { href: "/app/invoices", label: "Invoices", count: n.overdue },
    ...(has("campaigns") ? [{ href: "/app/reactivate", label: "Reactivate" }] : []), ...(has("automations") ? [{ href: "/app/automations", label: "Automations" }] : []),
    ...(has("supplies") ? [{ href: "/app/supplies", label: "Supplies" }] : []), ...(has("pages") ? [{ href: "/app/pages", label: "Landing pages" }] : []),
    { href: "/app/ask", label: "Ask" }, { href: "/app/settings", label: "Settings" },
  ];
}
