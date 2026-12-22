"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { State } from "@/app/app/actions";
import { requireAgency, switchBusiness } from "@/lib/auth";
import { one, q } from "@/lib/db";
import { createBusiness } from "@/lib/onboard";
import { UserError } from "@/lib/util";

export async function openBusiness(fd: FormData) {
  await requireAgency();
  const b = await one<{ id: number }>("select id from businesses where id=$1", [Number(fd.get("id")) || 0]);
  if (b) { await switchBusiness(b.id); redirect("/app"); }
}
export async function leaveBusiness() { await requireAgency(); await switchBusiness(null); redirect("/agency"); }
export async function addBusiness(_: State, fd: FormData): Promise<State> {
  await requireAgency();
  try {
    const r = await createBusiness({ name: String(fd.get("name") ?? ""), industry: String(fd.get("industry")), timezone: String(fd.get("timezone")), ownerName: String(fd.get("owner") ?? ""), ownerEmail: String(fd.get("email") ?? ""), password: String(fd.get("password") ?? "") });
    revalidatePath("/agency");
    return { ok: "Client added. This is their connection key for lead forms and the voice agent. Copy it now, it's shown once.", secret: r.key };
  } catch (e) { if (e instanceof UserError) return { error: e.message }; console.error(e); return { error: "Something went wrong. Nothing was added." }; }
}
const MODULES = ["campaigns", "automations", "supplies", "pages"];
export async function saveModules(_: State, fd: FormData): Promise<State> {
  await requireAgency();
  await q("update businesses set modules=$2 where id=$1", [Number(fd.get("id")) || 0, fd.getAll("m").map(String).filter((m) => MODULES.includes(m))]);
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}
