import { z } from "zod";
import { deskActions, deskPrompt } from "@/lib/ai/tools";
import { requireBusiness } from "@/lib/auth";
import { appUrl } from "@/lib/util";

/** Everything needed to set this client up on Retell: the script, and one custom function per action. */
export async function GET() {
  const { s, biz } = await requireBusiness();
  if (s.user.role === "staff") return new Response("Only the owner can download this.", { status: 403 });
  const headers = { Authorization: "Bearer <this client's connection key>" };
  const tool = (name: string, description: string, parameters: unknown) => ({ type: "custom", name, description, url: `${appUrl()}/api/voice/tools/${name}`, method: "POST", headers, parameters, speak_during_execution: true, speak_after_execution: true });
  const body = {
    begin_message: `Thanks for calling ${biz.name}, this is ${biz.ai_name}, the AI assistant. This call may be recorded. How can I help?`,
    general_prompt: (await deskPrompt(biz, "voice")) + "\n\nAt the start of the call, use the customer tool to see who is calling and today's date.",
    general_tools: [tool("customer", "Look up the caller: name, upcoming appointments, preferences, and today's date.", { type: "object", properties: {} }),
      ...Object.entries(deskActions(biz, 0, "voice")).map(([n, a]) => { const { $schema: _, ...p } = z.toJSONSchema(a.schema) as Record<string, unknown>; return tool(n, a.description, p); })],
    agent_webhook_url: `${appUrl()}/api/voice/events`,
  };
  return new Response(JSON.stringify(body, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="${biz.slug}-voice-agent.json"` } });
}
