"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { askQuestion } from "../actions";

export function AskBar() {
  const r = useRouter();
  return <form className="askbar" action={(fd) => { const v = String(fd.get("q")).trim(); if (v) r.push(`/app/ask?q=${encodeURIComponent(v)}`); }}><label className="sr" htmlFor="askq">Ask about your business</label><input id="askq" name="q" placeholder="Ask anything, like “who owes me money?”" autoComplete="off" /><button className="btn">Ask</button></form>;
}
const SUGGEST = ["Who owes me money?", "Which ads are bringing in bookings?", "What should I do today?", "Which customers haven't been in for three months?", "What supplies are low, and who's cheapest?"];
export function Chat({ first }: { first?: string }) {
  const [turns, setTurns] = useState<{ role: "user" | "assistant"; content: string }[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), input = useRef<HTMLInputElement>(null), started = useRef(false);
  async function go(text: string) {
    if (!text.trim() || busy) return;
    const next = [...turns, { role: "user" as const, content: text.trim() }];
    setTurns(next); setBusy(true); setError("");
    const r = await askQuestion(next).catch(() => ({ error: "Connection lost. Try again.", answer: undefined }));
    setBusy(false);
    if (r.answer) setTurns([...next, { role: "assistant", content: r.answer }]); else { setTurns(turns); setError(r.error ?? "Try again."); if (input.current) input.current.value = text; }
  }
  useEffect(() => { if (first && !started.current) { started.current = true; history.replaceState(null, "", "/app/ask"); go(first); } });
  return <div className="sheet">
    <div className="answers" aria-live="polite">{turns.map((t, i) => <p key={i} className={t.role === "user" ? "you" : "it"}>{t.content}</p>)}{busy && <p className="soft">Looking that up…</p>}{error && <p className="note err">{error}</p>}</div>
    {!turns.length && !busy && <div className="sugs" style={{ marginBottom: 16 }}>{SUGGEST.map((s) => <button key={s} className="btn quiet sm" onClick={() => go(s)}>{s}</button>)}</div>}
    <form className="askbar" onSubmit={(e) => { e.preventDefault(); const v = input.current!.value; input.current!.value = ""; go(v); }}><label className="sr" htmlFor="q">Your question</label><input id="q" ref={input} placeholder={turns.length ? "Ask a follow-up" : "Ask about leads, money, bookings, customers or stock"} autoComplete="off" /><button className="btn" disabled={busy}>Ask</button></form>
  </div>;
}
