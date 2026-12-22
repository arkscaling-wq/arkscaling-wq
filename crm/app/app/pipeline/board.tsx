"use client";
import Link from "next/link";
import { startTransition, useOptimistic, useState } from "react";
import { STAGES, STAGE_LABEL } from "@/lib/types";
import { money } from "@/lib/util-client";
import { moveDealTo } from "../actions";
export type Card = { id: number; contact_id: number; name: string; title: string; value_cents: number; stage: string; source: string; age: string };
export function Board({ deals }: { deals: Card[] }) {
  const [view, move] = useOptimistic(deals, (s, m: { id: number; stage: string }) => s.map((d) => (d.id === m.id ? { ...d, stage: m.stage } : d)));
  const [over, setOver] = useState(""), [err, setErr] = useState("");
  const go = (id: number, stage: string) => startTransition(async () => { move({ id, stage }); const r = await moveDealTo(id, stage); setErr(r?.error ?? ""); });
  return <>{err && <p className="note err" role="alert">{err}</p>}<div className="board">{STAGES.map((s) => { const list = view.filter((d) => d.stage === s); return <section key={s} className={`lane ${over === s ? "over" : ""}`} aria-label={STAGE_LABEL[s]} onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver("")} onDrop={(e) => { e.preventDefault(); setOver(""); const id = Number(e.dataTransfer.getData("text")); if (id) go(id, s); }}>
    <h3>{STAGE_LABEL[s]}</h3><p className="small soft num">{list.length} worth {money(list.reduce((a, d) => a + d.value_cents, 0))}</p>
    {list.map((d) => <article key={d.id} className="deal" draggable onDragStart={(e) => e.dataTransfer.setData("text", String(d.id))}><div className="row between" style={{ flexWrap: "nowrap" }}><Link href={`/app/contacts/${d.contact_id}`} className="strong" draggable={false}>{d.name || "No name"}</Link><span className="num">{money(d.value_cents)}</span></div><p className="small">{d.title}</p><p className="small soft">{d.source}, {d.age}</p>
      <label><span className="sr">Stage for {d.name}</span><select value={d.stage} onChange={(e) => go(d.id, e.target.value)}>{STAGES.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}</select></label></article>)}</section>; })}</div></>;
}
