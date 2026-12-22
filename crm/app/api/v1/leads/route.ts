import { bearer, businessByKey, fail, takeLead } from "@/lib/api";
import { UserError } from "@/lib/util";

/**
 * One address for every lead source: website forms, Zapier or Make (Facebook and Instagram lead forms), and Google Ads lead forms natively.
 * Send `sms_consent: true` only when the form showed consent wording that the person agreed to.
 */
export async function POST(req: Request) {
  const b: any = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return fail(400, "Send JSON.");
  const google = Array.isArray(b.user_column_data);
  const biz = await businessByKey(bearer(req) ?? (google ? String(b.google_key ?? "") : null));
  if (!biz) return fail(401, "Unauthorized");
  const col = (id: string) => b.user_column_data?.find((x: any) => x.column_id === id)?.string_value;
  try {
    const consent = b.sms_consent === true, mail = b.email_consent === true;
    const r = await takeLead(biz, google
      ? { name: col("FULL_NAME") ?? [col("FIRST_NAME"), col("LAST_NAME")].filter(Boolean).join(" "), phone: col("PHONE_NUMBER"), email: col("EMAIL"), source: "Google ads", campaign: b.campaign_id ? String(b.campaign_id) : undefined }
      : { name: b.name, phone: b.phone, email: b.email, source: b.source || "API", campaign: b.campaign, interest: b.interest, smsConsent: consent, emailConsent: mail, consentNote: consent || mail ? `Lead form (${b.source || "API"}), ${new Date().toISOString()}` : undefined });
    return Response.json({ contact_id: r.contact.id, new: r.isNew });
  } catch (e) { if (e instanceof UserError) return fail(422, e.message); throw e; }
}
