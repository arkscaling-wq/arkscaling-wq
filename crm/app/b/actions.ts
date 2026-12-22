"use server";
import { headers } from "next/headers";
import type { State } from "@/app/app/actions";
import { clientIp, jobsLater, publicLimit, takeLead } from "@/lib/api";
import { businessBySlug, upsertLead } from "@/lib/contacts";
import { one, q } from "@/lib/db";
import { book } from "@/lib/schedule";
import { str, UserError } from "@/lib/util";

const consentText = (n: string) => `I agree to receive appointment and marketing texts and emails from ${n}, including automated ones. Consent isn't a condition of purchase.`;
async function guard(fn: () => Promise<State>): Promise<State> {
  try { return await fn(); } catch (e) { if (e instanceof UserError) return { error: e.message }; console.error(e); return { error: "Something went wrong. Please try again." }; }
}
async function open(fd: FormData) {
  const biz = await businessBySlug(str(fd.get("biz"), 80));
  if (!biz) throw new UserError("This page is no longer available.");
  if (fd.get("company")) throw new UserError("Please try again."); // Hidden field only bots fill in.
  if (!(await publicLimit(biz, clientIp(await headers())))) throw new UserError("Too many requests. Please call us instead.");
  const consent = fd.get("consent") === "on";
  return { biz, person: { name: str(fd.get("name"), 120), phone: fd.get("phone"), email: fd.get("email"), smsConsent: consent, emailConsent: consent, consentNote: consent ? `${new Date().toISOString()} on web form: "${consentText(biz.name)}"` : undefined } };
}
export async function bookOnline(_: State, fd: FormData) {
  return guard(async () => {
    const { biz, person } = await open(fd);
    const slot = String(fd.get("slot") ?? ""), service = Number(fd.get("service"));
    if (!slot) throw new UserError("Pick a time.");
    const { contact } = await upsertLead(biz, { ...person, source: "Booking page" });
    const r = await book(biz, { contactId: contact.id, serviceId: service, startsAt: slot, by: "website" });
    jobsLater();
    return { ok: `You're booked: ${r.service}, ${r.when}.` };
  });
}
export async function signUp(_: State, fd: FormData) {
  return guard(async () => {
    const { biz, person } = await open(fd);
    const page = await one("select p.id, p.slug, s.name service, s.price_cents from pages p left join services s on s.id=p.service_id where p.business_id=$1 and p.slug=$2 and p.published", [biz.id, str(fd.get("page"), 80)]);
    if (!page) throw new UserError("This page is no longer available.");
    await takeLead(biz, { ...person, source: str(fd.get("source"), 60) || "Landing page", campaign: str(fd.get("campaign"), 120) || page.slug, interest: page.service, valueCents: page.price_cents });
    await q("update pages set leads=leads+1 where id=$1", [page.id]);
    return { ok: person.smsConsent ? `Thank you! Watch for a text from ${biz.name}.` : `Thank you! ${biz.name} will be in touch.` };
  });
}
