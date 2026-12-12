import { briefPool } from "@/lib/agent";
import { NETWORKS, parseNetwork, parseThresholds } from "@/lib/config";
import { errorJson, json } from "@/lib/http";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request, ctx: { params: Promise<{ network: string; address: string }> }) {
  const { network: n, address } = await ctx.params;
  const network = parseNetwork(n);
  if (!network) return json({ error: "network must be solana or base" }, 400);
  if (!NETWORKS[network].addressRe.test(address)) return json({ error: "invalid pool address" }, 400);
  try {
    return json(await briefPool(network, address, parseThresholds(new URL(req.url).searchParams)));
  } catch (e) {
    return errorJson(e);
  }
}
