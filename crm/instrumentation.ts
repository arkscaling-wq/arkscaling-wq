/** On a long-running server the app is its own clock. Serverless hosts call /api/cron instead. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL || process.env.DISABLE_TICK) return;
  const { tick } = await import("./lib/jobs");
  const g = globalThis as { __timer?: NodeJS.Timeout };
  if (g.__timer) return;
  const beat = () => tick().catch((e) => console.error("tick failed", e));
  g.__timer = setInterval(beat, 60_000);
  void beat();
}
