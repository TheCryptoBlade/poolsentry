import { scanFeed } from "@/lib/agent";
import { parseNetwork, parseThresholds } from "@/lib/config";
import { errorJson, json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const network = parseNetwork(sp.get("network"));
  if (!network) return json({ error: "network must be solana or base" }, 400);
  try {
    return json(await scanFeed(network, parseThresholds(sp)));
  } catch (e) {
    return errorJson(e);
  }
}
