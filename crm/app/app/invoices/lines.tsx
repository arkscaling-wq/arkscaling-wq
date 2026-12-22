"use client";
import { useState } from "react";
export function Lines() {
  const [n, setN] = useState(1);
  return <div className="stack">{Array.from({ length: n }, (_, i) => <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 70px 110px", gap: 8 }}><label className="f"><span className={i ? "sr" : ""}>Description</span><input name="description" required={!i} /></label><label className="f"><span className={i ? "sr" : ""}>Qty</span><input name="qty" type="number" min={1} defaultValue={1} /></label><label className="f"><span className={i ? "sr" : ""}>Price each</span><input name="price" inputMode="decimal" placeholder="0.00" required={!i} /></label></div>)}<div><button type="button" className="btn plain sm" onClick={() => setN(Math.min(n + 1, 20))}>Add another line</button></div></div>;
}
