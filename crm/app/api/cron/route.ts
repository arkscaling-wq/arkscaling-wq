import { bearer, fail } from "@/lib/api";
import { tick } from "@/lib/jobs";
import { safeEqual } from "@/lib/util";

export const maxDuration = 60;
/** For serverless hosts: call once a minute with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: Request) {
  const s = process.env.CRON_SECRET, k = bearer(req);
  if (!s || !k || !safeEqual(s, k)) return fail(401, "Unauthorized");
  await tick();
  return Response.json({ ok: true });
}
