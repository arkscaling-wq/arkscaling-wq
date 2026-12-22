import { Form, Submit } from "@/components/form";
import { requireBusiness } from "@/lib/auth";
import { campaignResults } from "@/lib/reports";
import { services } from "@/lib/schedule";
import { ago } from "@/lib/time";
import { money, str } from "@/lib/util";
import { campaignAction } from "../actions";
import { Builder } from "./builder";
export const metadata = { title: "Reactivate" };
export default async function Reactivate({ searchParams }: { searchParams: Promise<{ gap?: string }> }) {
  const { s, biz } = await requireBusiness(), gap = str((await searchParams).gap, 80), [list, menu] = await Promise.all([campaignResults(biz.id), services(biz.id)]);
  const drafts = list.filter((c) => c.status === "draft"), sent = list.filter((c) => c.status === "sent");
  return <><div className="head"><div><h1>{gap ? "Fill an open slot" : "Reactivate customers"}</h1><p className="soft">{gap || `Message people who've gone quiet. ${biz.ai_name} answers the replies and books them in.`}</p></div></div>
    <div className="stack-l">{s.user.role === "staff" ? <p className="note">Only the owner can send campaigns.</p> : <Builder assistant={biz.ai_name} business={biz.name} gap={gap} services={menu.map((m) => ({ id: m.id, name: m.name }))} />}
      {drafts.length > 0 && <section className="sheet"><h2>Drafts</h2><ul className="list">{drafts.map((c) => <li key={c.id} className="stack"><div><span className="strong">{c.name}</span> {c.created_by === "ai" && <span className="tag">Written by Ask</span>}<p className="pre">{c.message}</p></div><Form action={campaignAction} className="row"><input type="hidden" name="id" value={c.id} /><Submit className="btn sm" name="do" value="send" confirm={`Send "${c.name}" to everyone in this group now?`}>Send now</Submit><Submit className="btn danger sm" name="do" value="delete">Delete draft</Submit></Form></li>)}</ul></section>}
      <section className="sheet"><h2>Results</h2><div className="scroll"><table><thead><tr><th>Campaign</th><th className="right">Sent</th><th className="right">Replied</th><th className="right">Booked</th><th className="right">Booked value</th></tr></thead><tbody>{sent.map((c) => <tr key={c.id}><td><span className="strong">{c.name}</span><br /><span className="small soft">{ago(c.sent_at)}{c.sent < c.people && `, ${c.people - c.sent} still going out or skipped`}</span></td><td className="right num">{c.sent}</td><td className="right num">{c.replied}{c.sent > 0 && ` (${Math.round(c.replied / c.sent * 100)}%)`}</td><td className="right num">{c.booked}</td><td className="right num">{money(c.value_cents)}</td></tr>)}</tbody></table></div>{!sent.length && <p className="empty">Results appear here after your first campaign. A booking counts if it happens within 30 days of the message.</p>}</section></div></>;
}
