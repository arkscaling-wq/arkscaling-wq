import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { one, q } from "./db";
import type { Business } from "./types";
import { appUrl, sha, token } from "./util";

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(p: string) { const s = randomBytes(16); return `${s.toString("hex")}:${(await kdf(p, s, 64)).toString("hex")}`; }
export async function checkPassword(p: string, stored: string) {
  const [s, h] = stored.split(":");
  return timingSafeEqual(await kdf(p, Buffer.from(s, "hex"), 64), Buffer.from(h, "hex"));
}

export type Session = { user: { id: number; name: string; email: string; role: "agency" | "owner" | "staff" }; businessId: number | null };
const COOKIE = "session";

export async function signIn(userId: number, businessId: number | null) {
  const t = token(32);
  await q("insert into sessions(token_hash,user_id,active_business_id,expires_at) values ($1,$2,$3,now()+interval '14 days')", [sha(t), userId, businessId]);
  (await cookies()).set(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: appUrl().startsWith("https"), path: "/", maxAge: 14 * 86400 });
}
export async function signOut() {
  const jar = await cookies(), t = jar.get(COOKIE)?.value;
  if (t) await q("delete from sessions where token_hash=$1", [sha(t)]);
  jar.delete(COOKIE);
}
export const session = cache(async (): Promise<Session | null> => {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const r = await one("select u.id,u.name,u.email,u.role,u.business_id,s.active_business_id from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at>now()", [sha(t)]);
  // Only agency users may switch business; everyone else is pinned to their own, whatever the session says.
  return r ? { user: { id: r.id, name: r.name, email: r.email, role: r.role }, businessId: r.role === "agency" ? r.active_business_id : r.business_id } : null;
});
/** For every signed-in page and action: who is asking, and the one business they may touch. */
export async function requireBusiness(): Promise<{ s: Session; biz: Business }> {
  const s = await session();
  if (!s) redirect("/login");
  const biz = s.businessId ? await one<Business>("select * from businesses where id=$1", [s.businessId]) : undefined;
  if (!biz) redirect(s.user.role === "agency" ? "/agency" : "/login");
  return { s, biz };
}
export async function requireAgency() {
  const s = await session();
  if (!s) redirect("/login");
  if (s.user.role !== "agency") redirect("/app");
  return s;
}
export async function switchBusiness(id: number | null) {
  const t = (await cookies()).get(COOKIE)?.value;
  if (t) await q("update sessions set active_business_id=$2 where token_hash=$1", [sha(t), id]);
}
export async function setPassword(userId: number, p: string) {
  await q("update users set password_hash=$2 where id=$1", [userId, await hashPassword(p)]);
}
