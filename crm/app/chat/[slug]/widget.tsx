"use client";
import { useCallback, useEffect, useRef, useState } from "react";
type M = { id: number; direction: string; body: string };
export function Widget({ slug, business, assistant }: { slug: string; business: string; assistant: string }) {
  const [msgs, setMsgs] = useState<M[]>([]), [typing, setTyping] = useState(false), [err, setErr] = useState(""), key = `chat-${slug}`, tok = useRef<string | null>(null), box = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => { if (!tok.current || document.hidden) return; const r = await fetch(`/api/chat/${slug}`, { headers: { "x-visitor": tok.current } }).then((r) => r.json()).catch(() => null); if (r) { setMsgs(r.messages); setTyping(!!r.typing); } }, [slug]);
  useEffect(() => { try { tok.current = localStorage.getItem(key); } catch {} load(); const t = setInterval(load, 2500); return () => clearInterval(t); }, [key, load]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [msgs.length, typing]);
  async function say(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget, text = String(new FormData(f).get("t")).trim(); if (!text) return;
    f.reset(); setErr(""); setMsgs((m) => [...m, { id: -Date.now(), direction: "in", body: text }]);
    const r = await fetch(`/api/chat/${slug}`, { method: "POST", headers: { "Content-Type": "application/json", ...(tok.current ? { "x-visitor": tok.current } : {}) }, body: JSON.stringify({ text }) }).then((r) => r.json()).catch(() => ({ error: "You seem to be offline. Try again." }));
    if (r.error) setErr(r.error); else { tok.current = r.visitor; try { localStorage.setItem(key, r.visitor); } catch {} load(); }
  }
  return <div className="chat"><div className="top"><p className="strong">{business}</p><p className="small">{assistant}, AI assistant. Our team can step in at any time.</p></div>
    <div className="bubbles" ref={box} aria-live="polite">{!msgs.length && <div className="bub"><div className="b">Hi! Ask me anything, or tell me what you&rsquo;d like to book.</div></div>}{msgs.map((m) => <div key={m.id} className={`bub ${m.direction === "in" ? "out" : ""}`}><div className="b">{m.body}</div></div>)}{typing && <p className="small soft">{assistant} is typing…</p>}{err && <p className="note err">{err}</p>}</div>
    <form className="composer askbar" onSubmit={say}><label className="sr" htmlFor="t">Message</label><input id="t" name="t" placeholder="Type a message" autoComplete="off" maxLength={1500} /><button className="btn">Send</button></form></div>;
}
