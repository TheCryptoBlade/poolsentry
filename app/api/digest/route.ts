import { scanFeed } from "@/lib/agent";
import { parseNetwork, parseThresholds } from "@/lib/config";
import { digest } from "@/lib/digest";
import { NO_STORE } from "@/lib/http";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const network = parseNetwork(sp.get("network")) ?? "solana";
  try {
    const feed = await scanFeed(network, parseThresholds(sp));
    return new Response(digest(feed), { headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8" } });
  } catch (e) {
    return new Response(`error: ${e instanceof Error ? e.message : e}`, { status: 502, headers: NO_STORE });
  }
}
