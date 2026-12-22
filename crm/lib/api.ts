import { after } from "next/server";
import { allow, one } from "./db";
import { emit } from "./automations";
import { respond } from "./ai/receptionist";
import { upsertLead, type LeadInput } from "./contacts";
import { runDueJobs } from "./jobs";
import type { Business, Channel } from "./types";
import { sha } from "./util";

export const bearer = (req: Request) => /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
export async function businessByKey(key: string | null) {
  return key ? one<Business>("select * from businesses where api_key_hash=$1", [sha(key)]) : undefined;
}
export const answerLater = (bizId: number, contactId: number, channel: Channel) => after(() => respond(bizId, contactId, channel));
export const jobsLater = () => after(() => runDueJobs().then(() => {}));
export const fail = (status: number, error: string) => Response.json({ error }, { status });
/** Behind a proxy the last hop we trust is the first entry it adds; good enough for throttling, never for identity. */
export const clientIp = (h: Headers) => h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

/** New lead in, first message out within seconds. */
export async function takeLead(biz: Business, input: LeadInput) {
  const r = await upsertLead(biz, input);
  if (r.newDeal) { await emit(biz, "lead_created", { contactId: r.contact.id }); jobsLater(); }
  return r;
}
export async function publicLimit(biz: Business, ip: string) {
  return (await allow(`form:${biz.id}:${ip}`, 8, 60)) && (await allow(`form:${biz.id}`, 200, 60));
}
