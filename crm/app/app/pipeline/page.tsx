import { requireBusiness } from "@/lib/auth";
import { q } from "@/lib/db";
import { ago } from "@/lib/time";
import { Board, type Card } from "./board";
export const metadata = { title: "Pipeline" };
export default async function Pipeline() {
  const { biz } = await requireBusiness();
  const rows = await q("select d.id, d.contact_id, c.name, d.title, d.value_cents, d.stage, d.source, d.created_at from deals d join contacts c on c.id=d.contact_id where d.business_id=$1 and (d.closed_at is null or d.closed_at>now()-interval '30 days') order by d.updated_at desc limit 500", [biz.id]);
  return <><div className="head"><div><h1>Pipeline</h1><p className="soft">Leads move by themselves as people reply, book and visit. Won and lost show the last 30 days.</p></div></div><Board deals={rows.map(({ created_at, ...r }) => ({ ...r, age: ago(created_at) }) as Card)} /></>;
}
