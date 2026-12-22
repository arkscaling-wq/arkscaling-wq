import { logout } from "@/app/login/actions";
import { Form, Submit } from "@/components/form";
import { requireAgency } from "@/lib/auth";
import { q } from "@/lib/db";
import { INDUSTRIES } from "@/lib/onboard";
import { money } from "@/lib/util";
import { TimezoneSelect } from "@/components/bits";
import { addBusiness, openBusiness, saveModules } from "./actions";
export const metadata = { title: "Clients" };

const MOD = { campaigns: "Reactivate", automations: "Automations", supplies: "Supplies", pages: "Landing pages" };
export default async function Agency() {
  await requireAgency();
  const rows = await q(`select b.id, b.name, b.industry, b.modules,
    (select count(*) from deals d where d.business_id=b.id and d.created_at>now()-interval '30 days')::int leads,
    (select count(*) from appointments a where a.business_id=b.id and a.created_at>now()-interval '30 days')::int bookings,
    (select count(*) from appointments a where a.business_id=b.id and a.created_at>now()-interval '30 days' and a.booked_by='ai')::int ai,
    (select coalesce(sum(total_cents),0) from invoices i where i.business_id=b.id and i.status='paid' and i.paid_at>now()-interval '30 days')::int collected,
    (select count(*) from contacts c where c.business_id=b.id and c.needs_human is not null)::int waiting from businesses b order by b.name`);
  return <main style={{ maxWidth: 1080, margin: "0 auto" }}>
    <div className="head"><h1>Clients</h1><form action={logout}><button className="btn plain">Sign out</button></form></div>
    <div className="stack-l">
      <section className="sheet"><h2>Last 30 days</h2><div className="scroll"><table>
        <thead><tr><th>Business</th><th className="right">Leads</th><th className="right">Bookings</th><th className="right">By the assistant</th><th className="right">Collected</th><th className="right">Waiting on them</th><th /></tr></thead>
        <tbody>{rows.map((b) => <tr key={b.id}>
          <td><span className="strong">{b.name}</span><br /><span className="small soft">{INDUSTRIES[b.industry]?.label}</span>
            <details className="small"><summary>Features</summary><Form action={saveModules} className="stack"><input type="hidden" name="id" value={b.id} />
              {Object.entries(MOD).map(([k, l]) => <label className="check" key={k}><input type="checkbox" name="m" value={k} defaultChecked={b.modules.includes(k)} />{l}</label>)}<Submit className="btn quiet sm">Save features</Submit></Form></details></td>
          <td className="right num">{b.leads}</td><td className="right num">{b.bookings}</td><td className="right num">{b.ai}</td><td className="right num">{money(b.collected)}</td><td className="right num">{b.waiting}</td>
          <td className="right"><form action={openBusiness}><input type="hidden" name="id" value={b.id} /><button className="btn sm" aria-label={`Open ${b.name}`}>Open</button></form></td></tr>)}</tbody>
      </table></div>{!rows.length && <p className="empty">No clients yet. Add your first one below.</p>}</section>
      <section className="sheet"><h2>Add a client</h2><Form action={addBusiness} reset className="grid2">
        <label className="f">Business name<input name="name" required /></label>
        <label className="f">Type of business<select name="industry">{Object.entries(INDUSTRIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <label className="f">Owner&rsquo;s name<input name="owner" required /></label><label className="f">Owner&rsquo;s email<input name="email" type="email" required /></label>
        <label className="f">Starting password<input name="password" type="text" minLength={10} autoComplete="off" required /></label><label className="f">Timezone<TimezoneSelect value="America/New_York" /></label>
        <Submit>Add client</Submit></Form></section>
    </div></main>;
}
