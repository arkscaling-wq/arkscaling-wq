import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { signUp } from "@/app/b/actions";
import { Consent } from "@/components/consent";
import { Form, Submit } from "@/components/form";
import { one, q } from "@/lib/db";
import { str } from "@/lib/util";
type P = { params: Promise<{ slug: string; page: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const load = cache((slug: string, page: string) => one("select p.*, b.name business, b.slug biz, b.address from pages p join businesses b on b.id=p.business_id where b.slug=$1 and p.slug=$2 and p.published and 'pages'=any(b.modules)", [slug, page]));
export async function generateMetadata({ params }: P) { const x = await params, p = await load(x.slug, x.page); return p ? { title: { absolute: `${p.headline} | ${p.business}` }, description: p.body.slice(0, 160), robots: { index: true } } : {}; }
// Matches the names used for ad spend, so cost per booking lines up on the dashboard.
const SOURCES: Record<string, string> = { facebook: "Facebook ads", fb: "Facebook ads", meta: "Facebook ads", instagram: "Instagram", ig: "Instagram", google: "Google ads", tiktok: "TikTok ads" };
export default async function Landing({ params, searchParams }: P) {
  const x = await params, sp = await searchParams, p = await load(x.slug, x.page); if (!p) notFound();
  if (!/bot|crawl|spider|preview|facebookexternalhit/i.test((await headers()).get("user-agent") ?? "")) await q("update pages set views=views+1 where id=$1", [p.id]);
  const src = str(sp.utm_source, 60), source = SOURCES[src.toLowerCase()] ?? (sp.gclid ? "Google ads" : sp.fbclid ? "Facebook ads" : src || "Landing page");
  return <div className="land"><div className="land-l"><p className="strong">{p.business}</p><h1>{p.headline}</h1>{p.body && <p className="pre">{p.body}</p>}{p.offer && <p className="offer" style={{ color: "var(--ink)" }}>{p.offer}</p>}</div>
    <div className="land-r"><Form action={signUp} reset className="stack"><h2>Check availability</h2><input type="hidden" name="biz" value={p.biz} /><input type="hidden" name="page" value={p.slug} /><input type="hidden" name="source" value={source} /><input type="hidden" name="campaign" value={str(sp.utm_campaign, 120)} /><label className="f">Name<input name="name" autoComplete="name" required /></label><label className="f">Mobile number<input name="phone" type="tel" autoComplete="tel" required /></label><label className="f">Email<input name="email" type="email" autoComplete="email" /></label><Consent business={p.business} /><Submit>Check availability</Submit>{p.address && <p className="small soft">{p.address}</p>}</Form></div></div>;
}
