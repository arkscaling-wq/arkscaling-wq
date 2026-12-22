"use client";
import { useEffect, useState } from "react";
import { contactOptions } from "../actions";
type C = { id: number; name: string };
export function ContactPicker({ initial, existingOnly }: { initial?: C; existingOnly?: boolean }) {
  const [sel, setSel] = useState<C | undefined>(initial), [term, setTerm] = useState(""), [found, setFound] = useState<(C & { phone: string | null })[]>([]);
  useEffect(() => { if (term.length < 2 || sel) { setFound([]); return; } let live = true; const t = setTimeout(async () => { const r = await contactOptions(term); if (live) setFound(r); }, 200); return () => { live = false; clearTimeout(t); }; }, [term, sel]);
  if (sel) return <div className="note row between"><input type="hidden" name="contact" value={sel.id} /><span className="strong">{sel.name || "No name"}</span><button type="button" className="btn plain sm" onClick={() => { setSel(undefined); setTerm(""); }}>Change</button></div>;
  return <div className="stack"><label className="f">Customer<input name="name" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Start typing a name" autoComplete="off" required /></label>
    {found.length > 0 && <div className="stack" style={{ gap: 4 }}>{found.map((c) => <button type="button" key={c.id} className="btn quiet sm" style={{ justifyContent: "space-between" }} onClick={() => setSel(c)}><span>{c.name}</span><span className="small">{c.phone?.slice(-4) && `ends ${c.phone.slice(-4)}`}</span></button>)}</div>}
    {!existingOnly && term.length > 1 && <label className="f">Mobile number, if they&rsquo;re new<input name="phone" type="tel" /></label>}</div>;
}
