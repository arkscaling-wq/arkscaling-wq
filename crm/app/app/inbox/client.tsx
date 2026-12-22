"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { markRead } from "../actions";
/** Keeps the inbox live, and only marks a conversation read while someone is actually looking at it. */
export function Live({ contactId, last }: { contactId?: number; last: number }) {
  const r = useRouter(), end = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) r.refresh(); }, 5000); return () => clearInterval(t); }, [r]);
  useEffect(() => { const box = end.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; if (contactId && !document.hidden) markRead(contactId); }, [contactId, last]);
  return <div ref={end} />;
}
