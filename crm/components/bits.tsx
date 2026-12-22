export function TimezoneSelect({ value }: { value: string }) {
  const common = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "America/Toronto", "America/Vancouver"];
  const all = [...new Set([value, ...common, ...Intl.supportedValuesOf("timeZone")])];
  return <select name="timezone" defaultValue={value}>{all.map((t) => <option key={t} value={t}>{t.replace(/_/g, " ").replace("/", ": ")}</option>)}</select>;
}
export const STATUS_TAG: Record<string, [string, string]> = { sent: ["Unpaid", "tag"], paid: ["Paid", "tag mute"], void: ["Voided", "tag mute"], overdue: ["Overdue", "tag rasp"], draft: ["Draft", "tag gold"], booked: ["Booked", "tag"], completed: ["Completed", "tag mute"], no_show: ["No-show", "tag rasp"], cancelled: ["Cancelled", "tag mute"], ordered: ["Ordered", "tag"], received: ["Received", "tag mute"] };
export function Tag({ s }: { s: string }) { const [t, c] = STATUS_TAG[s] ?? [s, "tag"]; return <span className={c}>{t}</span>; }
export const WHO: Record<string, string> = { staff: "Your team", ai: "Assistant (text)", voice: "Assistant (phone)", website: "Booking page" };
