import { cacheGet, cacheSet } from "./cache";
import { NETWORKS } from "./config";
import type { NetworkId, PoolSnapshot, TokenInfo, TradeStats, TxWindow } from "./types";
import { toNum } from "./util";

const BASE = process.env.COINGECKO_API_BASE || "https://pro-api.coingecko.com/api/v3";

export class MissingKeyError extends Error {
  constructor() {
    super("COINGECKO_API_KEY is not set. Copy .env.example to .env.local and add your key.");
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export async function cg(path: string): Promise<Json> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new MissingKeyError();
  const res = await fetch(`${BASE}${path}`, {
    headers: { accept: "application/json", "x-cg-pro-api-key": key },
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`CoinGecko ${res.status} on ${path.split("?")[0]}: ${body.slice(0, 160)}`);
  }
  return res.json();
}

function txw(t: Json): TxWindow | null {
  if (!t) return null;
  return {
    buys: toNum(t.buys) ?? 0,
    sells: toNum(t.sells) ?? 0,
    buyers: toNum(t.buyers) ?? 0,
    sellers: toNum(t.sellers) ?? 0,
    uniqueTraders: toNum(t.unique_traders),
  };
}

/** Turn a JSON:API pool object (+ included tokens/dexes) into a flat snapshot. */
export function parsePool(network: NetworkId, p: Json, included: Json[] = []): PoolSnapshot {
  const a = p.attributes ?? {};
  const inc = new Map<string, Json>(included.map((x: Json) => [x.id, x]));
  const baseId: string = p.relationships?.base_token?.data?.id ?? "";
  const quoteId: string = p.relationships?.quote_token?.data?.id ?? "";
  const dexId: string = p.relationships?.dex?.data?.id ?? "";
  const addrOf = (id: string) => id.slice(id.indexOf("_") + 1);
  const quotes = NETWORKS[network].quotes;
  const norm = (x: string) => (network === "base" ? x.toLowerCase() : x);
  // The "new" token is normally the base token; flip if the base is SOL/USDC/WETH.
  let tokenId = baseId;
  let quoteTok = quoteId;
  if (quotes.has(norm(addrOf(baseId))) && !quotes.has(norm(addrOf(quoteId)))) {
    tokenId = quoteId;
    quoteTok = baseId;
  }
  const t = inc.get(tokenId)?.attributes ?? {};
  const q = inc.get(quoteTok)?.attributes ?? {};
  const [nameA, nameB] = String(a.name ?? "").split(" / ");
  const flipped = tokenId !== baseId;
  const created = a.pool_created_at ?? null;
  const ageMinutes = created ? Math.max(0, (Date.now() - Date.parse(created)) / 60000) : null;
  return {
    network,
    address: a.address,
    name: a.name ?? "",
    dex: inc.get(dexId)?.attributes?.name ?? dexId,
    createdAt: created,
    ageMinutes,
    priceUsd: toNum(flipped ? a.quote_token_price_usd : a.base_token_price_usd),
    fdvUsd: flipped ? null : toNum(a.fdv_usd),
    liquidityUsd: toNum(a.reserve_in_usd),
    priceChange: {
      m5: flipped ? null : toNum(a.price_change_percentage?.m5),
      h1: flipped ? null : toNum(a.price_change_percentage?.h1),
      h24: flipped ? null : toNum(a.price_change_percentage?.h24),
    },
    volumeUsd: {
      m5: toNum(a.volume_usd?.m5),
      h1: toNum(a.volume_usd?.h1),
      h24: toNum(a.volume_usd?.h24),
    },
    tx: { m5: txw(a.transactions?.m5), h1: txw(a.transactions?.h1), h24: txw(a.transactions?.h24) },
    token: {
      address: t.address ?? addrOf(tokenId),
      symbol: t.symbol ?? (flipped ? nameB : nameA) ?? "?",
      name: t.name ?? "",
      image: t.image_url && t.image_url !== "missing.png" ? t.image_url : null,
    },
    quote: { address: q.address ?? addrOf(quoteTok), symbol: q.symbol ?? (flipped ? nameA : nameB) ?? "?" },
  };
}

export async function getNewPools(network: NetworkId, page = 1): Promise<PoolSnapshot[]> {
  const j = await cg(`/onchain/networks/${network}/new_pools?include=base_token,quote_token,dex&page=${page}`);
  return (j.data ?? []).map((p: Json) => parsePool(network, p, j.included ?? []));
}

export async function getPool(network: NetworkId, address: string): Promise<PoolSnapshot | null> {
  const j = await cg(`/onchain/networks/${network}/pools/${address}?include=base_token,quote_token,dex`);
  if (!j.data) return null;
  return parsePool(network, j.data, j.included ?? []);
}

const INFO_TTL = 90_000;

export async function getTokenInfo(
  network: NetworkId,
  token: string,
  opts: { fresh?: boolean } = {},
): Promise<{ info: TokenInfo; cached: boolean }> {
  const key = `info:${network}:${token}`;
  if (!opts.fresh) {
    const hit = cacheGet<TokenInfo>(key);
    if (hit) return { info: hit, cached: true };
  }
  const j = await cg(`/onchain/networks/${network}/tokens/${token}/info`);
  const a = j.data?.attributes ?? {};
  const dist = a.holders?.distribution_percentage;
  const distribution = dist
    ? Object.fromEntries(Object.entries(dist).map(([k, v]) => [k, toNum(v) ?? 0]))
    : null;
  const yn = (v: unknown) => (v === "yes" || v === "no" ? v : null);
  const info: TokenInfo = {
    holdersCount: toNum(a.holders?.count),
    top10Pct: dist ? toNum(dist.top_10) : null,
    distribution,
    mintAuthority: yn(a.mint_authority),
    freezeAuthority: yn(a.freeze_authority),
    isHoneypot: a.is_honeypot ?? null,
    devAddress: a.developer_address ?? null,
    devHoldingPct: toNum(a.developer_holding_percentage),
    gtScore: toNum(a.gt_score),
    categories: a.categories ?? [],
    launchpad: a.launchpad_details
      ? {
          graduationPct: toNum(a.launchpad_details.graduation_percentage),
          completed: a.launchpad_details.completed ?? null,
        }
      : null,
  };
  cacheSet(key, info, INFO_TTL);
  return { info, cached: false };
}

export async function getTradeStats(network: NetworkId, pool: string): Promise<TradeStats> {
  const j = await cg(`/onchain/networks/${network}/pools/${pool}/trades`);
  const trades: Json[] = j.data ?? [];
  const byWallet = new Map<string, number>();
  let total = 0;
  let anomalous = 0;
  for (const t of trades) {
    const a = t.attributes ?? {};
    const v = toNum(a.volume_in_usd) ?? 0;
    total += v;
    if (a.is_anomalous) anomalous++;
    const w = a.tx_from_address ?? "?";
    byWallet.set(w, (byWallet.get(w) ?? 0) + v);
  }
  let topWallet: string | null = null;
  let topVol = 0;
  for (const [w, v] of byWallet) if (v > topVol) { topVol = v; topWallet = w; }
  const ts = trades.map((t) => t.attributes?.block_timestamp).filter(Boolean).sort();
  return {
    sampled: trades.length,
    windowStart: ts[0] ?? null,
    windowEnd: ts[ts.length - 1] ?? null,
    uniqueWallets: byWallet.size,
    anomalous,
    topWallet,
    topWalletSharePct: total > 0 ? (topVol / total) * 100 : null,
    totalVolumeUsd: total,
  };
}
