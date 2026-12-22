import Link from "next/link";
import { logout } from "@/app/login/actions";
import { leaveBusiness } from "@/app/agency/actions";
import { requireBusiness } from "@/lib/auth";
import { navFor } from "@/lib/nav";
export const metadata = { title: "More" };
export default async function More() {
  const { s, biz } = await requireBusiness();
  return <><div className="head"><h1>{biz.name}</h1></div><div className="sheet"><ul className="list">{(await navFor(biz)).slice(4).map((i) => <li key={i.href}><Link href={i.href} className="row between strong" style={{ textDecoration: "none", minHeight: 28 }}>{i.label}{!!i.count && <span className="count">{i.count}</span>}</Link></li>)}</ul></div>
    <div className="row" style={{ marginTop: 16 }}>{s.user.role === "agency" && <form action={leaveBusiness}><button className="btn quiet">All clients</button></form>}<form action={logout}><button className="btn plain">Sign out</button></form></div></>;
}
