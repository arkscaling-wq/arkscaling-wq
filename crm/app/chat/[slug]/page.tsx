import { notFound } from "next/navigation";
import { businessBySlug } from "@/lib/contacts";
import { Widget } from "./widget";
export const metadata = { title: { absolute: "Chat" } };
export default async function ChatPage({ params }: { params: Promise<{ slug: string }> }) { const b = await businessBySlug((await params).slug); if (!b) notFound(); return <Widget slug={b.slug} business={b.name} assistant={b.ai_name} />; }
