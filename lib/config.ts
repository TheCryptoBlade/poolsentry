import type { NetworkId, Thresholds } from "./types";

export const ATTRIBUTION = "Data: CoinGecko API / GeckoTerminal";

export const DEFAULT_THRESHOLDS: Thresholds = {
  minLiquidityUsd: 10_000,
  maxTop10Pct: 50,
  minAgeMinutes: 30,
};

/** Fixed rule constants (documented in README). */
export const RULES = {
  /** Top-10 share at or above this is always HIGH severity. */
  top10HighPct: 80,
  /** Developer wallet holding at or above this % is flagged. */
  devHoldingPct: 10,
  /** "Buys but no sells" needs at least this many buys to count. */
  noSellMinBuys: 10,
  /** Buy/sell (or sell/buy) ratio at or above this is one-sided. */
  sideRatio: 5,
  /** One-sided ratio only counts with at least this many trades on the big side. */
  sideMinTrades: 20,
  /** Volume at or above this from fewer than washMaxTraders wallets is HIGH. */
  washMinVolumeUsd: 5_000,
  washMaxTraders: 10,
  /** Average volume per unique trader above this (with < 50 traders) is MEDIUM. */
  volPerTraderUsd: 2_500,
  volPerTraderMaxTraders: 50,
  /** 24h volume above this multiple of liquidity (and >= $10k) is MEDIUM. */
  turnoverMultiple: 10,
  turnoverMinVolumeUsd: 10_000,
  /** Single wallet share of sampled trade volume (brief only). */
  topWalletSharePct: 50,
  topWalletMinTrades: 10,
  /** Need at least this many trades and traders before calling trade flow "organic". */
  flowMinTrades: 10,
  flowMinTraders: 5,
  /** Reported liquidity above this multiple of FDV is treated as unreliable. */
  liqOverFdvMultiple: 1.5,
};

export interface NetworkConfig {
  id: NetworkId;
  label: string;
  quotes: Set<string>;
  explorerToken: (a: string) => string;
  explorerName: string;
  gtPool: (a: string) => string;
  addressRe: RegExp;
}

export const NETWORKS: Record<NetworkId, NetworkConfig> = {
  solana: {
    id: "solana",
    label: "Solana",
    quotes: new Set([
      "So11111111111111111111111111111111111111112", // wSOL
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
      "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
    ]),
    explorerToken: (a) => `https://solscan.io/token/${a}`,
    explorerName: "Solscan",
    gtPool: (a) => `https://www.geckoterminal.com/solana/pools/${a}`,
    addressRe: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  },
  base: {
    id: "base",
    label: "Base",
    quotes: new Set([
      "0x4200000000000000000000000000000000000006", // WETH
      "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", // USDC
      "0xfde4c96c8593536e31f229ea8f37b2ada2699bb2", // USDT
      "0x0000000000000000000000000000000000000000", // native ETH (Uniswap v4)
      "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", // native ETH placeholder
    ]),
    explorerToken: (a) => `https://basescan.org/token/${a}`,
    explorerName: "BaseScan",
    gtPool: (a) => `https://www.geckoterminal.com/base/pools/${a}`,
    // 20-byte pool address, or 32-byte pool id (e.g. Uniswap v4)
    addressRe: /^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/,
  },
};

export function parseNetwork(v: string | null | undefined): NetworkId | null {
  if (!v) return "solana";
  return v === "solana" || v === "base" ? v : null;
}

function num(v: string | null, def: number, min: number, max: number) {
  if (v == null || v === "") return def;
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

export function parseThresholds(sp: URLSearchParams): Thresholds {
  return {
    minLiquidityUsd: num(sp.get("minLiq"), DEFAULT_THRESHOLDS.minLiquidityUsd, 0, 100_000_000),
    maxTop10Pct: num(sp.get("maxTop10"), DEFAULT_THRESHOLDS.maxTop10Pct, 1, 100),
    minAgeMinutes: num(sp.get("minAge"), DEFAULT_THRESHOLDS.minAgeMinutes, 0, 10_080),
  };
}
