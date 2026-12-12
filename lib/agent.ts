import { ATTRIBUTION, NETWORKS } from "./config";
import { getNewPools, getPool, getTokenInfo, getTradeStats } from "./coingecko";
import { countFlags, evaluate, riskLevel, summarize } from "./rules";
import { getMints } from "./solana";
import type { BriefResponse, FeedResponse, NetworkId, OnchainResult, PoolAssessment, Thresholds, TokenInfo, TraceStep } from "./types";
import { mapLimit } from "./util";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

class Tracer {
  steps: TraceStep[] = [];
  t0 = Date.now();
  async run<T>(step: string, fn: () => Promise<{ value: T; detail: string; status?: TraceStep["status"] }>): Promise<T> {
    const s = Date.now();
    try {
      const r = await fn();
      this.steps.push({ step, detail: r.detail, ms: Date.now() - s, status: r.status ?? "ok" });
      return r.value;
    } catch (e) {
      this.steps.push({ step, detail: msg(e), ms: Date.now() - s, status: "error" });
      throw e;
    }
  }
  skip(step: string, detail: string) {
    this.steps.push({ step, detail, ms: 0, status: "skipped" });
  }
  total() { return Date.now() - this.t0; }
}

/** Scan the newest pools on a network and assess every one. */
export async function scanFeed(network: NetworkId, thresholds: Thresholds, limit = 20): Promise<FeedResponse> {
  const tr = new Tracer();

  const pools = await tr.run("Fetch new pools", async () => {
    const p = (await getNewPools(network)).slice(0, limit);
    return { value: p, detail: `GET /onchain/networks/${network}/new_pools → ${p.length} pools` };
  });

  const infos = await tr.run("Fetch token info (holders, authorities)", async () => {
    let cached = 0, failed = 0;
    const r = await mapLimit(pools, 8, async (p) => {
      try {
        const x = await getTokenInfo(network, p.token.address);
        if (x.cached) cached++;
        return { info: x.info as TokenInfo | null, error: undefined as string | undefined };
      } catch (e) {
        failed++;
        return { info: null, error: msg(e) };
      }
    });
    return {
      value: r,
      detail: `GET /onchain/networks/${network}/tokens/{addr}/info × ${pools.length} (${pools.length - cached - failed} live, ${cached} cached, ${failed} failed)`,
      status: failed === pools.length && pools.length > 0 ? "error" : "ok",
    };
  });

  let onchain = new Map<string, OnchainResult>();
  if (network === "solana") {
    onchain = await tr.run("Verify mints on Solana", async () => {
      const r = await getMints(pools.map((p) => p.token.address));
      const ok = [...r.results.values()].filter((x) => x.ok).length;
      return {
        value: r.results,
        detail: `RPC getMultipleAccounts (jsonParsed) → ${ok}/${pools.length} mints read${r.slot ? ` at slot ${r.slot}` : ""} (${r.cached} cached, ${r.calls} call${r.calls === 1 ? "" : "s"})`,
        status: ok === 0 && pools.length > 0 ? "error" : "ok",
      };
    });
  } else {
    tr.skip("Verify mints on Solana", "Base selected: onchain mint check is Solana-only, using CoinGecko authority fields");
  }

  const assessed = await tr.run("Apply risk rules", async () => {
    const out: PoolAssessment[] = pools.map((pool, i) => {
      const info = infos[i].info;
      const oc = onchain.get(pool.token.address) ?? null;
      const flags = evaluate({ pool, info, onchain: oc, thresholds });
      const risk = riskLevel(flags);
      return { pool, info, infoError: infos[i].error, onchain: oc, flags, risk, counts: countFlags(flags), summary: summarize(pool, flags, risk) };
    });
    const c = { HIGH: 0, MEDIUM: 0, LOW: 0 };
    out.forEach((a) => c[a.risk]++);
    return { value: out, detail: `${out.length} pools → ${c.HIGH} HIGH, ${c.MEDIUM} MEDIUM, ${c.LOW} LOW` };
  });

  return {
    network,
    fetchedAt: new Date().toISOString(),
    thresholds,
    pools: assessed,
    trace: tr.steps,
    totalMs: tr.total(),
    attribution: ATTRIBUTION,
  };
}

/** Full brief for one pool: fresh pool data, token info, recent trades, onchain mint. */
export async function briefPool(network: NetworkId, address: string, thresholds: Thresholds): Promise<BriefResponse> {
  const tr = new Tracer();
  const net = NETWORKS[network];

  const pool = await tr.run("Fetch pool", async () => {
    const p = await getPool(network, address);
    if (!p) throw new Error("Pool not found on CoinGecko");
    return { value: p, detail: `GET /onchain/networks/${network}/pools/${address.slice(0, 6)}… → ${p.name} on ${p.dex}` };
  });

  const [infoR, tradesR, onchainR] = await Promise.all([
    tr.run("Fetch token info", async () => {
      const r = await getTokenInfo(network, pool.token.address, { fresh: true });
      return { value: r.info, detail: `GET /onchain/networks/${network}/tokens/${pool.token.address.slice(0, 6)}…/info → holders ${r.info.holdersCount ?? "n/a"}, top10 ${r.info.top10Pct != null ? r.info.top10Pct + "%" : "n/a"}` };
    }).catch((e) => ({ error: msg(e) })),
    tr.run("Fetch recent trades", async () => {
      const t = await getTradeStats(network, address);
      return { value: t, detail: `GET /onchain/networks/${network}/pools/{addr}/trades → ${t.sampled} trades, ${t.uniqueWallets} wallets` };
    }).catch(() => null),
    network === "solana"
      ? tr.run("Verify mint on Solana", async () => {
          const r = await getMints([pool.token.address]);
          const o = r.results.get(pool.token.address)!;
          return {
            value: o,
            detail: o.ok
              ? `RPC getMultipleAccounts → ${o.program}, mintAuthority=${o.mintAuthority ? "SET" : "null"}, freezeAuthority=${o.freezeAuthority ? "SET" : "null"}${o.extensions.length ? `, extensions: ${o.extensions.join(", ")}` : ""}`
              : o.error,
            status: o.ok ? "ok" : "error",
          };
        })
      : Promise.resolve(null),
  ]);
  if (network !== "solana") tr.skip("Verify mint on Solana", "Base selected: using CoinGecko authority fields");

  const info = infoR && "error" in infoR ? null : (infoR as TokenInfo);
  const infoError = infoR && "error" in infoR ? (infoR as { error: string }).error : undefined;
  const trades = tradesR;
  const onchain = onchainR;

  const flags = await tr.run("Apply risk rules", async () => {
    const f = evaluate({ pool, info, onchain, trades, thresholds });
    return { value: f, detail: `${f.length} checks → ${riskLevel(f)}` };
  });
  const risk = riskLevel(flags);

  return {
    network,
    fetchedAt: new Date().toISOString(),
    thresholds,
    pool,
    info,
    infoError,
    onchain,
    trades,
    flags,
    risk,
    counts: countFlags(flags),
    summary: summarize(pool, flags, risk),
    trace: tr.steps,
    totalMs: tr.total(),
    links: [
      { label: "GeckoTerminal pool", url: net.gtPool(pool.address) },
      { label: `${net.explorerName} token`, url: net.explorerToken(pool.token.address) },
    ],
    attribution: ATTRIBUTION,
  };
}
