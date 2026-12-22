import { one, q, tx } from "./db";
import type { Business, Contact } from "./types";
import { emailOf, phoneOf, str, UserError } from "./util";

export const getBusiness = (id: number) => one<Business>("select * from businesses where id=$1", [id]);
export const businessBySlug = (slug: string) => one<Business>("select * from businesses where slug=$1", [slug]);
export const getContact = (bizId: number, id: number) => one<Contact>("select * from contacts where business_id=$1 and id=$2", [bizId, id]);
export async function mustContact(bizId: number, id: number) {
  const c = await getContact(bizId, id);
  if (!c) throw new UserError("That customer no longer exists.");
  return c;
}

export type LeadInput = {
  name?: string; phone?: unknown; email?: unknown; source: string; campaign?: string; interest?: string; valueCents?: number;
  smsConsent?: boolean; emailConsent?: boolean; consentNote?: string;
};

/**
 * Every lead source funnels through here. Someone already on file keeps their name and opt-out:
 * anyone can type another person's number into a form, so a form never overwrites a known customer.
 */
export async function upsertLead(biz: Business, input: LeadInput): Promise<{ contact: Contact; isNew: boolean; newDeal: boolean }> {
  const phone = phoneOf(input.phone), email = emailOf(input.email);
  if (!phone && !email) throw new UserError("Add a valid phone number or email.");
  return tx(async () => {
    let c = await one<Contact>(
      "select * from contacts where business_id=$1 and (phone=$2 or email=$3) order by (phone is not distinct from $2) desc limit 1", [biz.id, phone, email]);
    const isNew = !c;
    if (!c) {
      c = (await one<Contact>(
        `insert into contacts(business_id,name,phone,email,source,campaign,sms_consent,email_consent,consent_note)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
        [biz.id, str(input.name, 120), phone, email, str(input.source, 60) || "manual", str(input.campaign, 120) || null,
          !!input.smsConsent && !!phone, !!input.emailConsent && !!email, input.smsConsent || input.emailConsent ? str(input.consentNote, 300) : null]))!;
    } else {
      c = (await one<Contact>(
        `update contacts set name=case when name='' then $2 else name end,
           sms_consent = sms_consent or ($3 and phone is not distinct from $5),
           email_consent = email_consent or ($4 and email is not distinct from $6),
           consent_note = coalesce(consent_note, $7) where id=$1 returning *`,
        [c.id, str(input.name, 120), !!input.smsConsent && !!phone, !!input.emailConsent && !!email, phone, email,
          input.smsConsent || input.emailConsent ? str(input.consentNote, 300) : null]))!;
    }
    const open = await one("select id from deals where contact_id=$1 and stage in ('new','talking','booked')", [c.id]);
    if (!open) await q("insert into deals(business_id,contact_id,title,value_cents,source,campaign) values ($1,$2,$3,$4,$5,$6)",
      [biz.id, c.id, str(input.interest, 120) || "New enquiry", input.valueCents ?? 0, str(input.source, 60) || "manual", str(input.campaign, 120) || null]);
    return { contact: c, isNew, newDeal: !open };
  });
}

export async function moveDeal(bizId: number, contactId: number, to: "talking" | "booked" | "won", from: string[]) {
  await q(`update deals set stage=$3, updated_at=now(), closed_at=case when $3='won' then now() end
           where business_id=$1 and contact_id=$2 and stage = any($4)`, [bizId, contactId, to, from]);
}
