// Creates the first agency login. Usage: ADMIN_EMAIL=you@agency.com ADMIN_PASSWORD='long password' npm run setup
import { hashPassword } from "@/lib/auth";
import { q } from "@/lib/db";
import { emailOf } from "@/lib/util";

const email = emailOf(process.env.ADMIN_EMAIL), pw = process.env.ADMIN_PASSWORD ?? "";
if (!email || pw.length < 10) { console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (10+ characters)."); process.exit(1); }
await q("insert into users(role,name,email,password_hash) values ('agency',$1,$2,$3) on conflict (email) do update set password_hash=excluded.password_hash where users.role='agency'", [process.env.ADMIN_NAME || "Agency", email, await hashPassword(pw)]);
console.log(`Agency login ready for ${email}.`);
process.exit(0);
