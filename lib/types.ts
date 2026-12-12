export type NetworkId = "solana" | "base";

export type Severity = "high" | "medium" | "low" | "info" | "pass";
export type RiskLevel = "HIGH" | "MEDIUM" | "LOW";

export interface Thresholds {
  /** Pools with less USD liquidity than this get a "thin liquidity" flag. */
  minLiquidityUsd: number;
  /** Top-10 holders owning more than this % of supply get flagged. */
  maxTop10Pct: number;
  /** Pools younger than this many minutes get a "very new" flag. */
  minAgeMinutes: number;
}

export interface TxWindow {
  buys: number;
  sells: number;
  buyers: number;
  sellers: number;
  uniqueTraders: number | null;
}

export interface PoolSnapshot {
  network: NetworkId;
  address: string;
  name: string;
  dex: string;
  createdAt: string | null;
  ageMinutes: number | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  priceChange: { m5: number | null; h1: number | null; h24: number | null };
  volumeUsd: { m5: number | null; h1: number | null; h24: number | null };
  tx: { m5: TxWindow | null; h1: TxWindow | null; h24: TxWindow | null };
  token: { address: string; symbol: string; name: string; image: string | null };
  quote: { address: string; symbol: string };
}

export interface TokenInfo {
  holdersCount: number | null;
  top10Pct: number | null;
  distribution: Record<string, number> | null;
  mintAuthority: "yes" | "no" | null;
  freezeAuthority: "yes" | "no" | null;
  isHoneypot: string | null;
  devAddress: string | null;
  devHoldingPct: number | null;
  gtScore: number | null;
  categories: string[];
  launchpad: { graduationPct: number | null; completed: boolean | null } | null;
}

export interface OnchainMint {
  ok: true;
  slot: number | null;
  program: "spl-token" | "spl-token-2022" | string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string | null;
  decimals: number | null;
  extensions: string[];
  permanentDelegate: string | null;
  transferHookProgram: string | null;
  transferFeeBps: number | null;
}
export interface OnchainError {
  ok: false;
  error: string;
}
export type OnchainResult = OnchainMint | OnchainError;

export interface TradeStats {
  sampled: number;
  windowStart: string | null;
  windowEnd: string | null;
  uniqueWallets: number;
  anomalous: number;
  topWallet: string | null;
  topWalletSharePct: number | null;
  totalVolumeUsd: number;
}

export interface Flag {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  source: "CoinGecko API" | "Solana RPC" | "CoinGecko API + Solana RPC" | "Agent rule";
}

export interface TraceStep {
  step: string;
  detail: string;
  ms: number;
  status: "ok" | "error" | "skipped" | "cached";
}

export interface PoolAssessment {
  pool: PoolSnapshot;
  info: TokenInfo | null;
  infoError?: string;
  onchain: OnchainResult | null;
  trades?: TradeStats | null;
  flags: Flag[];
  risk: RiskLevel;
  counts: { high: number; medium: number; low: number; info: number; pass: number };
  summary: string;
}

export interface FeedResponse {
  network: NetworkId;
  fetchedAt: string;
  thresholds: Thresholds;
  pools: PoolAssessment[];
  trace: TraceStep[];
  totalMs: number;
  attribution: string;
}

export interface BriefResponse extends PoolAssessment {
  network: NetworkId;
  fetchedAt: string;
  thresholds: Thresholds;
  trace: TraceStep[];
  totalMs: number;
  links: { label: string; url: string }[];
  attribution: string;
}
