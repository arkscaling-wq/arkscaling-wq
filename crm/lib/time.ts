const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string, o: Intl.DateTimeFormatOptions) {
  const k = tz + JSON.stringify(o);
  let f = fmtCache.get(k);
  if (!f) fmtCache.set(k, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o })));
  return f;
}
export function isTimezone(tz: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}
function wall(d: Date, tz: string) {
  const p = Object.fromEntries(fmt(tz, { hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
}
/** YYYY-MM-DD in the business's timezone. */
export function localDay(d: Date, tz: string) {
  const w = wall(d, tz);
  return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}
export function localMinutes(d: Date, tz: string) { const w = wall(d, tz); return w.h * 60 + w.min; }
/** Wall-clock day + minutes in a timezone -> instant. Second pass settles daylight-saving edges. */
export function toInstant(day: string, minutes: number, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d, 0, minutes);
  let t = target;
  for (let i = 0; i < 2; i++) {
    const w = wall(new Date(t), tz);
    t += target - Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s);
  }
  return new Date(t);
}
export function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
export function weekday(day: string) { return ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(day + "T00:00:00Z").getUTCDay()]; }
export const hm = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
export const clock = (d: Date, tz: string) => fmt(tz, { hour: "numeric", minute: "2-digit" }).format(d);
export const dayLabel = (d: Date, tz: string) => fmt(tz, { weekday: "short", month: "short", day: "numeric" }).format(d);
export const longDay = (d: Date, tz: string) => fmt(tz, { weekday: "long", month: "long", day: "numeric" }).format(d);
export const when = (d: Date, tz: string) => `${dayLabel(d, tz)} at ${clock(d, tz)}`;
export const plainDay = (day: string) => dayLabel(new Date(day + "T12:00:00Z"), "UTC");
export function ago(d: Date | string | null, now = Date.now()) {
  if (!d) return "never";
  const s = Math.max(0, (now - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const n = Math.floor(s / 86400);
  return n < 60 ? `${n}d ago` : `${Math.floor(n / 30)} months ago`;
}

/** Marketing texts only go out 9am-8pm local: inside the 8am-9pm federal window, with margin. */
const OPEN = 9 * 60, CLOSE = 20 * 60;
export function nextMarketingTime(from: Date, tz: string): Date {
  const m = localMinutes(from, tz);
  if (m >= OPEN && m < CLOSE) return from;
  const day = localDay(from, tz);
  return toInstant(m < OPEN ? day : addDays(day, 1), OPEN, tz);
}
