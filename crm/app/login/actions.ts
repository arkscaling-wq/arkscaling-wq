"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { State } from "@/app/app/actions";
import { clientIp } from "@/lib/api";
import { checkPassword, signIn, signOut } from "@/lib/auth";
import { allow, one } from "@/lib/db";
import { emailOf } from "@/lib/util";

const DUMMY = "00".repeat(16) + ":" + "00".repeat(64);
export async function login(_: State, fd: FormData): Promise<State> {
  const email = emailOf(fd.get("email")) ?? "", pw = String(fd.get("password") ?? "").slice(0, 200);
  if (!(await allow(`login:${email}`, 10, 15)) || !(await allow(`login-ip:${clientIp(await headers())}`, 40, 15))) return { error: "Too many tries. Wait 15 minutes." };
  const u = await one("select * from users where email=$1", [email]);
  // Same work and same words whether or not the account exists.
  if (!(await checkPassword(pw, u?.password_hash ?? DUMMY)) || !u) return { error: "That email and password don't match." };
  await signIn(u.id, null);
  redirect(u.role === "agency" ? "/agency" : "/app");
}
export async function logout() { await signOut(); redirect("/login"); }
