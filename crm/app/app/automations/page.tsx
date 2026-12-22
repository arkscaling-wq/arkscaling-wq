import { Form, Submit } from "@/components/form";
import { requireBusiness } from "@/lib/auth";
import { ACTIONS, MERGE_FIELDS, TRIGGERS, type Automation } from "@/lib/automations";
import { q } from "@/lib/db";
import { automationAction, saveAutomation } from "../actions";
export const metadata = { title: "Automations" };
const delay = (m: number) => !m ? "straight away" : m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? "" : "s"}` : m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${m} minutes`;
function Fields({ a }: { a?: Automation }) {
  const d = a?.delay_min ?? 0, u = d && d % 1440 === 0 ? "days" : d && d % 60 === 0 ? "hours" : "minutes";
  return <>{a && <input type="hidden" name="id" value={a.id} />}<label className="f">Name<input name="name" defaultValue={a?.name} required /></label><label className="f">When<select name="trigger" defaultValue={a?.trigger}>{Object.entries(TRIGGERS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select></label>
    <label className="f">Wait<span className="hint">For upcoming appointments, this is how long before</span><span className="row" style={{ flexWrap: "nowrap" }}><input name="delay" type="number" min={0} max={1000} defaultValue={d / { days: 1440, hours: 60, minutes: 1 }[u]} /><select name="unit" defaultValue={u} aria-label="Unit"><option>minutes</option><option>hours</option><option>days</option></select></span></label>
    <div className="grid2"><label className="f">Do this<select name="action" defaultValue={a?.action}>{Object.entries(ACTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label><label className="f">Send by<select name="channel" defaultValue={a?.channel}><option value="sms">Text</option><option value="email">Email</option></select></label></div>
    <label className="f">Message, alert or tag<span className="hint">You can use {MERGE_FIELDS.map((f) => `{{${f}}}`).join(" ")}</span><textarea name="message" defaultValue={a?.message} required /></label></>;
}
export default async function Automations() {
  const { s, biz } = await requireBusiness(), can = s.user.role !== "staff";
  const rows = await q<Automation & { ran: number; skipped: number }>(`select a.*, (select count(*) from jobs j where j.business_id=a.business_id and j.status='done' and (j.payload->>'automationId')::int=a.id)::int ran,
    (select count(*) from jobs j where j.business_id=a.business_id and j.status='skipped' and (j.payload->>'automationId')::int=a.id)::int skipped from automations a where business_id=$1 order by id`, [biz.id]);
  return <><div className="head"><div><h1>Automations</h1><p className="soft">What happens without anyone lifting a finger. Follow-ups stop by themselves once someone replies or books.</p></div></div>
    <div className="stack-l"><section className="sheet"><ul className="list">{rows.map((a) => <li key={a.id}><div className="row between" style={{ alignItems: "flex-start" }}><div style={{ flex: "1 1 340px" }}><span className="strong">{a.name}</span> {!a.enabled && <span className="tag mute">Off</span>}<p className="small soft">{TRIGGERS[a.trigger].label}, {a.trigger === "before_appointment" ? `${delay(a.delay_min)} before` : a.delay_min ? `after ${delay(a.delay_min)}` : delay(0)}. Ran {a.ran} times{a.skipped > 0 && `, skipped ${a.skipped}`}.</p><p className="pre">{a.message}</p></div>
      {can && <Form action={automationAction} quiet><input type="hidden" name="id" value={a.id} /><Submit className="btn quiet sm">{a.enabled ? "Switch off" : "Switch on"}</Submit></Form>}</div>
      {can && <details><summary>Edit</summary><Form action={saveAutomation} className="stack" style={{ maxWidth: 620 }}><Fields a={a} /><Submit>Save automation</Submit></Form><Form action={automationAction}><input type="hidden" name="id" value={a.id} /><Submit className="btn danger sm" name="do" value="delete" confirm={`Delete "${a.name}"?`}>Delete automation</Submit></Form></details>}</li>)}</ul></section>
      {can && <section className="sheet"><details><summary>New automation</summary><Form action={saveAutomation} reset className="stack" style={{ maxWidth: 620 }}><Fields /><Submit>Save automation</Submit></Form></details></section>}</div></>;
}
