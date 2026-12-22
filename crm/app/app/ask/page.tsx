import { requireBusiness } from "@/lib/auth";
import { Chat } from "./chat";
export const metadata = { title: "Ask" };
export default async function Ask({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireBusiness();
  return <><div className="head"><h1>Ask about your business</h1></div><Chat first={(await searchParams).q} /></>;
}
