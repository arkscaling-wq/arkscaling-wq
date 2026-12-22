process.env.PGLITE_DIR ??= "memory://";
process.env.DISABLE_TICK = "1";
import { one, q } from "@/lib/db";
import { getBusiness } from "@/lib/contacts";
import { createBusiness } from "@/lib/onboard";
import type { Contact } from "@/lib/types";

let n = Math.floor(Math.random() * 1e6) * 1000;
/** A timezone where it is about midday right now, so sending-hours rules don't depend on when tests run. */
export function middayZone() { const h = new Date().getUTCHours(), off = 12 - h; return off === 0 ? "Etc/GMT" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; }
export function midnightZone() { const h = new Date().getUTCHours(), off = h <= 12 ? -h : 24 - h; return off === 0 ? "Etc/GMT" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`; }
export async function shop(over: Record<string, unknown> = {}) {
  const r = await createBusiness({ name: `Test Shop ${++n}`, industry: "med_spa", timezone: middayZone(), ownerName: "Owner", ownerEmail: `o${n}@example.com`, password: "long-enough-pw" });
  await q(`update businesses set hours='{"mon":["09:00","17:00"],"tue":["09:00","17:00"],"wed":["09:00","17:00"],"thu":["09:00","17:00"],"fri":["09:00","17:00"],"sat":["09:00","17:00"],"sun":["09:00","17:00"]}' where id=$1`, [r.id]);
  for (const [k, v] of Object.entries(over)) await q(`update businesses set ${k}=$2 where id=$1`, [r.id, v]);
  const biz = (await getBusiness(r.id))!, services = await q("select * from services where business_id=$1 order by id", [r.id]);
  return { biz, key: r.key, services };
}
export async function person(bizId: number, over: Partial<Contact> = {}) {
  const c = (await one<Contact>("insert into contacts(business_id,name,phone,email,sms_consent,email_consent) values ($1,'Pat Lee',$2,$3,true,true) returning *", [bizId, `+1555${String(++n).slice(-7).padStart(7, "0")}`, `p${n}@example.com`]))!;
  for (const [k, v] of Object.entries(over)) await q(`update contacts set ${k}=$2 where id=$1`, [c.id, v]);
  return (await one<Contact>("select * from contacts where id=$1", [c.id]))!;
}
