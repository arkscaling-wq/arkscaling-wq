"use client";
import { useEffect, useState } from "react";
import { Form, Submit } from "@/components/form";
import { createCampaign, draftMessage, previewAudience } from "../actions";
const GROUPS = { lapsed: "Haven't visited in a while", never_booked: "Enquired but never booked", big_spenders: "Best customers, gone quiet", no_show: "Didn't show and never rebooked", tag: "Everyone with a tag" };
type P = Awaited<ReturnType<typeof previewAudience>>;
export function Builder({ assistant, business, gap, services }: { assistant: string; business: string; gap: string; services: { id: number; name: string }[] }) {
  const [kind, setKind] = useState<keyof typeof GROUPS>("lapsed"), [days, setDays] = useState(90), [serviceId, setService] = useState(""), [tag, setTag] = useState(""), [spend, setSpend] = useState(500), [channel, setChannel] = useState("sms");
  const [msg, setMsg] = useState(gap ? `Hi {{first_name}}, it's {{assistant}} at {{business}}. We just had a spot open up ${gap}. Would you like it?` : "Hi {{first_name}}, it's {{assistant}} at {{business}}. It's been a while and we'd love to see you again. Want me to find you a time this week?");
  const [p, setP] = useState<P>(), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const seg = JSON.stringify({ kind, days, serviceId: kind === "lapsed" ? serviceId : "", tag, minCents: spend * 100 });
  useEffect(() => { let live = true; const t = setTimeout(async () => { const r = await previewAudience(JSON.parse(seg), channel); if (live) setP(r); }, 250); return () => { live = false; clearTimeout(t); }; }, [seg, channel]);
  const shown = msg.replace(/\{\{\s*first_name\s*\}\}/g, p?.sample[0]?.split(" ")[0] ?? "Sam").replace(/\{\{\s*assistant\s*\}\}/g, assistant).replace(/\{\{\s*business\s*\}\}/g, business).replace(/\{\{\s*booking_link\s*\}\}/g, "(your booking link)");
  return <Form action={createCampaign} className="two"><input type="hidden" name="segment" value={seg} /><input type="hidden" name="name" value={gap ? `Fill ${gap}`.slice(0, 110) : GROUPS[kind]} />
    <section className="sheet stack"><h2>Who to message</h2><div className="grid2"><label className="f">Group<select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>{Object.entries(GROUPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {["lapsed", "never_booked", "big_spenders"].includes(kind) && <label className="f">For at least<select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[14, 30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>}
      {kind === "lapsed" && <label className="f">Who came in for<select value={serviceId} onChange={(e) => setService(e.target.value)}><option value="">Anything</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      {kind === "big_spenders" && <label className="f">Spent at least ($)<input type="number" min={0} value={spend} onChange={(e) => setSpend(Number(e.target.value))} /></label>}
      {kind === "tag" && <label className="f">Tag<input value={tag} onChange={(e) => setTag(e.target.value)} /></label>}
      <label className="f">Send by<select name="channel" value={channel} onChange={(e) => setChannel(e.target.value)}><option value="sms">Text</option><option value="email">Email</option></select></label></div>
      <label className="f">Message<textarea name="message" rows={5} value={msg} onChange={(e) => setMsg(e.target.value)} required /></label>
      <div className="row"><button type="button" className="btn quiet sm" disabled={busy} onClick={async () => { setBusy(true); setErr(""); const r = await draftMessage(JSON.parse(seg)); setBusy(false); if (r.text) setMsg(r.text); else setErr(r.error ?? ""); }}>{busy ? "Writing…" : "Write it for me"}</button>{["first_name", "booking_link"].map((f) => <button key={f} type="button" className="btn plain sm" onClick={() => setMsg(`${msg} {{${f}}}`)}>Add {f.replace("_", " ")}</button>)}</div>{err && <p className="note err">{err}</p>}</section>
    <section className="sheet stack"><div aria-live="polite">{p ? <><h2>{p.count} {p.count === 1 ? "person" : "people"} will get this</h2><p className="small soft">{p.sample.join(", ")}{p.count > p.sample.length && " and more"}</p>{Object.keys(p.skipped).length > 0 && <p className="small" style={{ marginTop: 8 }}>Left out: {Object.entries(p.skipped).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ")}.</p>}</> : <p className="soft">Counting…</p>}</div>
      <div className="bub"><div className="b">{shown}{channel === "sms" && !/\bstop\b/i.test(msg) && " Reply STOP to opt out."}</div></div><p className="small soft">Goes out between 9am and 8pm, a few seconds apart.</p>
      <div className="row"><Submit name="do" value="send" confirm={`Send this to ${p?.count ?? 0} people?`}>Send campaign</Submit><Submit className="btn quiet" name="do" value="draft">Save as draft</Submit></div></section></Form>;
}
