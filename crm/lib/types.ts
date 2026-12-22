export type Hours = Record<string, [string, string] | null>;
export type Business = {
  id: number; slug: string; name: string; industry: string; timezone: string; phone: string | null; email: string | null;
  address: string | null; about: string; hours: Hours; booking_notice_min: number; ai_name: string; ai_mode: "auto" | "draft" | "off";
  ai_tone: string; ai_offer: string; ai_rules: string; sms_number: string | null; mail_from: string | null;
  alert_phone: string | null; alert_email: string | null; stripe_account: string | null; review_url: string | null; modules: string[];
};
export type Contact = {
  id: number; business_id: number; name: string; phone: string | null; email: string | null; source: string; campaign: string | null;
  tags: string[]; notes: string; preferences: string; sms_consent: boolean; email_consent: boolean; consent_note: string | null;
  opted_out_at: Date | null; ai_paused: boolean; needs_human: string | null; unread: boolean; last_visit_at: Date | null; created_at: Date;
};
export type Channel = "sms" | "email" | "web" | "voice" | "social";
export type Message = {
  id: number; contact_id: number; channel: Channel; direction: "in" | "out"; author: string; subject: string | null; body: string;
  status: string; error: string | null; scripted: boolean; created_at: Date;
};
export type Service = { id: number; name: string; description: string; duration_min: number; price_cents: number; rebook_days: number | null; active: boolean };
export type Staff = { id: number; name: string; title: string; service_ids: number[] | null; active: boolean };
export type Slot = { startsAt: string; staffId: number; staffName: string; label: string };
export const STAGES = ["new", "talking", "booked", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = { new: "New lead", talking: "In conversation", booked: "Booked", won: "Won", lost: "Lost" };
