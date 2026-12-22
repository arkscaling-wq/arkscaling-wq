import { Form, Submit } from "@/components/form";
import { requireBusiness } from "@/lib/auth";
import { q } from "@/lib/db";
import { services } from "@/lib/schedule";
import { savePage } from "../actions";
export const metadata = { title: "Landing pages" };
export default async function Pages() {
  const { s, biz } = await requireBusiness(), can = s.user.role !== "staff";
  const [rows, menu] = await Promise.all([q("select p.*, s.name service from pages p left join services s on s.id=p.service_id where p.business_id=$1 order by p.id desc", [biz.id]), services(biz.id)]);
  return <><div className="head"><div><h1>Landing pages</h1><p className="soft">Point ads here. Anyone who signs up and agrees to texts hears from {biz.ai_name} within a minute.</p></div></div><div className="stack-l">
    <section className="sheet"><div className="scroll"><table><thead><tr><th>Page</th><th className="right">Visits</th><th className="right">Leads</th><th className="right">Sign-up rate</th><th /></tr></thead><tbody>{rows.map((p) => <tr key={p.id}><td><a href={`/p/${biz.slug}/${p.slug}`} target="_blank" className="strong">{p.headline}</a> {!p.published && <span className="tag mute">Hidden</span>}<br /><span className="small soft">{p.service ?? "No specific service"}</span></td><td className="right num">{p.views}</td><td className="right num">{p.leads}</td><td className="right num">{p.views ? `${(p.leads / p.views * 100).toFixed(1)}%` : "No visits"}</td><td className="right">{can && <Form action={savePage} quiet><input type="hidden" name="id" value={p.id} /><Submit className="btn plain sm" name="do" value="toggle">{p.published ? "Hide" : "Publish"}</Submit></Form>}</td></tr>)}</tbody></table></div>{!rows.length && <p className="empty">No pages yet.</p>}</section>
    {can && <section className="sheet"><h2>New page</h2><Form action={savePage} reset className="stack" style={{ maxWidth: 620 }}><label className="f">Headline<input name="headline" required maxLength={160} /></label><label className="f">What to say<textarea name="body" /></label><label className="f">Offer, if there is one<input name="offer" /></label><div className="grid2"><label className="f">Service<select name="service"><option value="">None in particular</option>{menu.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label><label className="f">Web address ending<input name="slug" placeholder="spring-offer" /></label></div><Submit>Publish page</Submit></Form></section>}</div></>;
}
