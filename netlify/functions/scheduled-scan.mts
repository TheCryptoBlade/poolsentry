// Optional autonomous mode: every 15 minutes, scan new Solana pools and post a
// digest to a Discord webhook. Does nothing unless DISCORD_WEBHOOK_URL is set.
export default async () => {
  const hook = process.env.DISCORD_WEBHOOK_URL;
  const site = process.env.URL;
  if (!hook || !site) return new Response("skipped: DISCORD_WEBHOOK_URL or URL not set");
  const res = await fetch(`${site}/api/digest?network=solana`, { cache: "no-store" });
  const text = await res.text();
  if (!res.ok) return new Response(`scan failed: ${text}`, { status: 502 });
  await fetch(hook, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: "```\n" + text.slice(0, 1900) + "\n```" }),
  });
  return new Response("posted");
};

export const config = { schedule: "*/15 * * * *" };
