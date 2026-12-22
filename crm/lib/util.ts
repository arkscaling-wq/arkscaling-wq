import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
export { money } from "./util-client";

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "Frontdesk";
export const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = (n = 24) => randomBytes(n).toString("base64url");
export function safeEqual(a: string, b: string) {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}
export function toCents(v: unknown) {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
}
/** Normalise to E.164. Bare 10-digit numbers are treated as US/Canada. */
export function phoneOf(v: unknown): string | null {
  const s = String(v ?? "").trim();
  const d = s.replace(/\D/g, "");
  if (s.startsWith("+") && d.length >= 8 && d.length <= 15) return "+" + d;
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return null;
}
export function emailOf(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s) && s.length < 200 ? s : null;
}
export const showPhone = (p: string | null) => p?.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3") ?? "";
export const slugify = (s: string) => s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
export const firstName = (n: string) => n.trim().split(/\s+/)[0] || "there";
export const str = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max);
/** An error whose message is safe and useful to show to the person using the app. */
export class UserError extends Error {}
