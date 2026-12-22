import Anthropic from "@anthropic-ai/sdk";

/**
 * The agent loop runs on our own server through the Messages API, so customer data stays in our database.
 * Clinics will need a HIPAA agreement with every vendor that touches messages, this one included.
 */
export const MODEL = process.env.AI_MODEL || "claude-opus-5-6";
let c: Anthropic | undefined;
export const claude = () => (c ??= new Anthropic({ timeout: 90_000 }));

export const common = {
  model: MODEL, max_tokens: 16000, thinking: { type: "adaptive" as const }, cache_control: { type: "ephemeral" as const },
  // If a safety check declines a message, another Claude model answers within the same request.
  betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const,
};
export const textOf = (m: Anthropic.Beta.Messages.BetaMessage) => m.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
