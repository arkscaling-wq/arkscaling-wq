import { one, q, tx } from "./db";
import { installDefaults } from "./automations";
import { hashPassword } from "./auth";
import { sha, slugify, token, UserError, emailOf, str } from "./util";
import { isTimezone } from "./time";

export const INDUSTRIES: Record<string, { label: string; services: [string, number, number, number | null][] }> = {
  med_spa: { label: "Med spa", services: [["Consultation", 30, 0, null], ["Botox", 30, 42000, 90], ["Dermal filler", 60, 75000, 270], ["HydraFacial", 60, 19900, 30], ["Laser hair removal", 45, 25000, 42]] },
  massage: { label: "Massage therapy", services: [["60-minute massage", 60, 11000, 30], ["90-minute massage", 90, 15500, 30], ["Deep tissue massage", 60, 13000, 30]] },
  clinic: { label: "Private clinic", services: [["New patient visit", 45, 22000, null], ["Follow-up visit", 20, 11000, 90]] },
  dental: { label: "Dental clinic", services: [["New patient exam", 60, 15000, 180], ["Cleaning", 60, 12000, 180], ["Whitening", 90, 39900, 365], ["Emergency visit", 30, 17500, null]] },
  other: { label: "Other bookings business", services: [["Appointment", 60, 10000, null]] },
};

/** Sets a client up with a menu, a provider and the standard automations. The API key is shown once and only its hash is kept. */
export async function createBusiness(o: { name: string; industry: string; timezone: string; ownerName: string; ownerEmail: string; password: string }) {
  const name = str(o.name, 120), email = emailOf(o.ownerEmail), kind = Object.hasOwn(INDUSTRIES, o.industry) ? o.industry : "other";
  if (!name) throw new UserError("Enter the business name.");
  if (!email) throw new UserError("Enter a valid owner email.");
  if (o.password.length < 10) throw new UserError("Use a password of at least 10 characters.");
  if (!isTimezone(o.timezone)) throw new UserError("Pick a valid timezone.");
  if (await one("select 1 from users where email=$1", [email])) throw new UserError("Someone already signs in with that email.");
  const key = "crm_" + token(24), pw = await hashPassword(o.password);
  return tx(async () => {
    let slug = slugify(name) || "business";
    if (await one("select 1 from businesses where slug=$1", [slug])) slug += "-" + token(3).toLowerCase().replace(/[^a-z0-9]/g, "x");
    const b = (await one<{ id: number }>("insert into businesses(slug,name,industry,timezone,email,alert_email,api_key_hash) values ($1,$2,$3,$4,$5,$5,$6) returning id", [slug, name, kind, o.timezone, email, sha(key)]))!;
    await q("insert into users(business_id,role,name,email,password_hash) values ($1,'owner',$2,$3,$4)", [b.id, str(o.ownerName, 120) || name, email, pw]);
    for (const [n, d, p, r] of INDUSTRIES[kind].services) await q("insert into services(business_id,name,duration_min,price_cents,rebook_days) values ($1,$2,$3,$4,$5)", [b.id, n, d, p, r]);
    await q("insert into staff(business_id,name) values ($1,$2)", [b.id, str(o.ownerName, 120) || "Provider 1"]);
    await installDefaults(b.id);
    return { id: b.id, slug, key };
  });
}
