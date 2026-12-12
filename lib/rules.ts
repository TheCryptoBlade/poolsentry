import { RULES } from "./config";
import type { Flag, OnchainResult, PoolSnapshot, RiskLevel, Thresholds, TokenInfo, TradeStats } from "./types";
import { fmtAge, fmtPct, fmtUsd, short } from "./util";

export interface RuleInput {
  pool: PoolSnapshot;
  info: TokenInfo | null;
  onchain: OnchainResult | null;
  trades?: TradeStats | null;
  thresholds: Thresholds;
}

const int = (n: number) => n.toLocaleString("en-US");

/** Deterministic rule engine. Every flag quotes the exact numbers it used. */
export function evaluate({ pool, info, onchain, trades, thresholds }: RuleInput): Flag[] {
  const f: Flag[] = [];
  const cg = "CoinGecko API" as const;

  // 1. Liquidity
  const liq = pool.liquidityUsd;
  if (liq === null) {
    f.push({ id: "liquidity", severity: "medium", title: "Liquidity unknown", detail: "CoinGecko returned no reserve value for this pool yet, so there's no way to check you could exit.", source: cg });
  } else if (liq < thresholds.minLiquidityUsd) {
    f.push({ id: "liquidity", severity: "high", title: "Thin liquidity", detail: `Only ${fmtUsd(liq)} in the pool, below your ${fmtUsd(thresholds.minLiquidityUsd)} floor. Small sells can move the price a lot, and exiting may be hard.`, source: cg });
  } else {
    f.push({ id: "liquidity", severity: "pass", title: "Liquidity above floor", detail: `${fmtUsd(liq)} in the pool (floor ${fmtUsd(thresholds.minLiquidityUsd)}).`, source: cg });
  }

  if (liq !== null && pool.fdvUsd && pool.fdvUsd > 0 && liq >= thresholds.minLiquidityUsd && liq > pool.fdvUsd * RULES.liqOverFdvMultiple) {
    f.push({ id: "liq-vs-fdv", severity: "medium", title: "Liquidity figure looks unreliable", detail: `Reported liquidity ${fmtUsd(liq)} is ${(liq / pool.fdvUsd).toFixed(1)}x the token's ${fmtUsd(pool.fdvUsd)} FDV. Real pools can't hold more than the token is worth, so don't trust the liquidity number.`, source: cg });
  }

  // 2. Holder concentration
  const top10 = info?.top10Pct ?? null;
  if (!info) {
    f.push({ id: "holders", severity: "info", title: "Holder data unavailable", detail: "Token info could not be loaded from CoinGecko, so holder concentration is unknown.", source: cg });
  } else if (top10 === null) {
    f.push({ id: "holders", severity: "info", title: "Holders not indexed yet", detail: "CoinGecko has no holder distribution for this token yet (common for brand-new tokens). Treat concentration as unknown.", source: cg });
  } else if (top10 >= RULES.top10HighPct) {
    f.push({ id: "holders", severity: "high", title: "Top holders own most of supply", detail: `Top 10 wallets hold ${fmtPct(top10)} of supply${info.holdersCount ? ` across ${int(info.holdersCount)} holders` : ""}. A few wallets can dump on everyone else.`, source: cg });
  } else if (top10 > thresholds.maxTop10Pct) {
    f.push({ id: "holders", severity: "medium", title: "Concentrated holders", detail: `Top 10 wallets hold ${fmtPct(top10)} of supply, above your ${fmtPct(thresholds.maxTop10Pct, 0)} limit${info.holdersCount ? ` (${int(info.holdersCount)} holders)` : ""}.`, source: cg });
  } else {
    f.push({ id: "holders", severity: "pass", title: "Holder spread OK", detail: `Top 10 wallets hold ${fmtPct(top10)} (limit ${fmtPct(thresholds.maxTop10Pct, 0)})${info.holdersCount ? `, ${int(info.holdersCount)} holders` : ""}.`, source: cg });
  }
  if (info?.devHoldingPct != null && info.devHoldingPct >= RULES.devHoldingPct) {
    f.push({ id: "dev", severity: "medium", title: "Developer holds a big bag", detail: `The developer wallet ${short(info.devAddress)} holds ${fmtPct(info.devHoldingPct, 2)} of supply.`, source: cg });
  }

  // 3. Mint / freeze authority (Solana: verified onchain; Base: CoinGecko field)
  const verified = onchain && onchain.ok ? onchain : null;
  for (const kind of ["mint", "freeze"] as const) {
    const label = kind === "mint" ? "Mint" : "Freeze";
    const what = kind === "mint" ? "the creator can print more supply and dilute holders" : "the creator can freeze any holder's tokens so they can't sell";
    if (verified) {
      const auth = kind === "mint" ? verified.mintAuthority : verified.freezeAuthority;
      const cgSays = kind === "mint" ? info?.mintAuthority : info?.freezeAuthority;
      const disagree = cgSays && ((cgSays === "yes") !== Boolean(auth)) ? ` (CoinGecko reported "${cgSays}"; the onchain value wins.)` : "";
      if (auth) {
        f.push({ id: kind, severity: "high", title: `${label} authority still active`, detail: `Verified onchain at slot ${verified.slot ?? "?"}: ${kind} authority is ${short(auth, 6)}, so ${what}.${disagree}`, source: "Solana RPC" });
      } else {
        f.push({ id: kind, severity: "pass", title: `${label} authority revoked`, detail: `Verified onchain at slot ${verified.slot ?? "?"}: ${kind} authority is null.${disagree}`, source: "Solana RPC" });
      }
    } else {
      const v = kind === "mint" ? info?.mintAuthority : info?.freezeAuthority;
      const why = onchain && !onchain.ok ? ` Onchain check failed (${onchain.error}), using CoinGecko's field.` : "";
      if (v === "yes") f.push({ id: kind, severity: "high", title: `${label} authority still active`, detail: `CoinGecko reports ${kind} authority = yes, so ${what}.${why}`, source: cg });
      else if (v === "no") f.push({ id: kind, severity: "pass", title: `${label} authority revoked`, detail: `CoinGecko reports ${kind} authority = no.${why}`, source: cg });
      else f.push({ id: kind, severity: "info", title: `${label} authority unknown`, detail: `No ${kind} authority data available.${why}`, source: cg });
    }
  }

  // 3b. Token-2022 extensions that give the issuer control (Solana only)
  if (verified) {
    if (verified.permanentDelegate) {
      f.push({ id: "t22-delegate", severity: "high", title: "Permanent delegate set", detail: `Token-2022 permanentDelegate = ${short(verified.permanentDelegate, 6)}. That address can move or burn tokens from any wallet.`, source: "Solana RPC" });
    }
    if (verified.transferHookProgram) {
      f.push({ id: "t22-hook", severity: "medium", title: "Transfer hook program", detail: `Every transfer calls program ${short(verified.transferHookProgram, 6)}, which can block or tax transfers.`, source: "Solana RPC" });
    }
    if (verified.transferFeeBps && verified.transferFeeBps > 0) {
      f.push({ id: "t22-fee", severity: "medium", title: "Transfer fee", detail: `Token-2022 transfer fee of ${(verified.transferFeeBps / 100).toFixed(2)}% on every transfer.`, source: "Solana RPC" });
    }
  }

  // 4. Volume vs buyers/sellers (24h window = since creation for fresh pools)
  const tx = pool.tx.h24;
  const vol = pool.volumeUsd.h24 ?? 0;
  if (tx) {
    const traders = tx.uniqueTraders ?? tx.buyers + tx.sellers;
    let volFlag = false;
    if (tx.buys >= RULES.noSellMinBuys && tx.sells === 0) {
      f.push({ id: "no-sells", severity: "high", title: "Buys but zero sells", detail: `${int(tx.buys)} buys from ${int(tx.buyers)} wallets and 0 sells. Nobody has sold yet, so you can't confirm the token is sellable.`, source: cg });
      volFlag = true;
    } else if (tx.sells > 0 && tx.buys / tx.sells >= RULES.sideRatio && tx.buys >= RULES.sideMinTrades) {
      f.push({ id: "one-sided", severity: "medium", title: "One-sided buying", detail: `${int(tx.buys)} buys vs ${int(tx.sells)} sells (${(tx.buys / tx.sells).toFixed(1)}:1). Very few sells can mean selling is restricted or flow is staged.`, source: cg });
      volFlag = true;
    } else if (tx.buys > 0 && tx.sells / tx.buys >= RULES.sideRatio && tx.sells >= RULES.sideMinTrades) {
      f.push({ id: "dumping", severity: "medium", title: "Heavy selling", detail: `${int(tx.sells)} sells vs ${int(tx.buys)} buys (${(tx.sells / tx.buys).toFixed(1)}:1). Holders are exiting.`, source: cg });
      volFlag = true;
    }
    if (vol >= RULES.washMinVolumeUsd && traders < RULES.washMaxTraders) {
      f.push({ id: "wash", severity: "high", title: "Volume from very few wallets", detail: `${fmtUsd(vol)} of 24h volume came from only ${int(traders)} unique traders. Volume like this is easy to fake.`, source: cg });
      volFlag = true;
    } else if (traders > 0 && traders < RULES.volPerTraderMaxTraders && vol / traders > RULES.volPerTraderUsd) {
      f.push({ id: "vol-per-trader", severity: "medium", title: "Volume doesn't match trader count", detail: `${fmtUsd(vol)} volume over ${int(traders)} unique traders = ${fmtUsd(vol / traders)} per trader.`, source: cg });
      volFlag = true;
    }
    if (liq && liq > 0 && vol >= RULES.turnoverMinVolumeUsd && vol / liq >= RULES.turnoverMultiple) {
      f.push({ id: "turnover", severity: "medium", title: "Volume far above liquidity", detail: `24h volume ${fmtUsd(vol)} is ${(vol / liq).toFixed(1)}x the ${fmtUsd(liq)} liquidity. That much churn is often wash trading.`, source: cg });
      volFlag = true;
    }
    if (!volFlag && (tx.buys + tx.sells < RULES.flowMinTrades || traders < RULES.flowMinTraders)) {
      f.push({ id: "flow", severity: "info", title: "Too few trades to judge", detail: `Only ${int(tx.buys)} buys / ${int(tx.sells)} sells from ${int(traders)} unique traders so far (${fmtUsd(vol)} volume). Not enough flow to tell if it's organic.`, source: cg });
    } else if (!volFlag) {
      f.push({ id: "flow", severity: "pass", title: "Trade flow looks organic", detail: `${int(tx.buys)} buys / ${int(tx.sells)} sells from ${int(traders)} unique traders, ${fmtUsd(vol)} volume (24h).`, source: cg });
    }
  } else {
    f.push({ id: "flow", severity: "info", title: "No trade data yet", detail: "CoinGecko returned no transaction counts for this pool yet.", source: cg });
  }

  // 4b. Trade-level checks (brief only)
  if (trades && trades.sampled > 0) {
    if (trades.anomalous > 0) {
      f.push({ id: "anomalous", severity: "medium", title: "Anomalous trades", detail: `CoinGecko marked ${trades.anomalous} of the last ${trades.sampled} trades as anomalous.`, source: cg });
    }
    if (trades.sampled >= RULES.topWalletMinTrades && trades.topWalletSharePct !== null && trades.topWalletSharePct >= RULES.topWalletSharePct) {
      f.push({ id: "top-wallet", severity: "medium", title: "One wallet dominates trading", detail: `Wallet ${short(trades.topWallet)} did ${fmtPct(trades.topWalletSharePct)} of the volume in the last ${trades.sampled} trades (${fmtUsd(trades.totalVolumeUsd)}).`, source: cg });
    }
  }

  // 5. Honeypot (CoinGecko field)
  if (info?.isHoneypot === "yes") {
    f.push({ id: "honeypot", severity: "high", title: "Honeypot", detail: "CoinGecko flags this token as a honeypot (is_honeypot = yes).", source: cg });
  }

  // 6. Pool age
  if (pool.ageMinutes !== null && pool.ageMinutes < thresholds.minAgeMinutes) {
    f.push({ id: "age", severity: "low", title: "Very new pool", detail: `Pool created ${fmtAge(pool.ageMinutes)} ago (your minimum is ${thresholds.minAgeMinutes}m). Most rugs happen in the first hours.`, source: cg });
  }

  // 7. Launchpad context
  if (info?.launchpad && info.launchpad.completed === false) {
    f.push({ id: "launchpad", severity: "info", title: "Still on launchpad curve", detail: info.launchpad.graduationPct != null ? `Bonding curve ${fmtPct(info.launchpad.graduationPct, 1)} complete; not graduated to a DEX pool yet.` : "Token is still on its launchpad and has not graduated yet.", source: cg });
  }

  return f;
}

export function countFlags(flags: Flag[]) {
  const c = { high: 0, medium: 0, low: 0, info: 0, pass: 0 };
  for (const x of flags) c[x.severity]++;
  return c;
}

const KEY_CHECKS = ["liquidity", "holders", "mint", "freeze"];

/** Key checks (liquidity, holders, mint, freeze) that had no data. */
export function unknownKeyChecks(flags: Flag[]) {
  return flags.filter((x) => KEY_CHECKS.includes(x.id) && (x.severity === "info" || (x.id === "liquidity" && x.title === "Liquidity unknown")));
}

export function riskLevel(flags: Flag[]): RiskLevel {
  const c = countFlags(flags);
  if (c.high > 0) return "HIGH";
  if (c.medium > 0) return "MEDIUM";
  // Never call a pool LOW risk when half the key checks had no data.
  if (unknownKeyChecks(flags).length >= 2) return "MEDIUM";
  return "LOW";
}

export function summarize(pool: PoolSnapshot, flags: Flag[], risk: RiskLevel): string {
  const bad = flags.filter((x) => x.severity === "high" || x.severity === "medium");
  const unknown = flags.filter((x) => x.severity === "info" && x.id !== "launchpad").length;
  const sym = pool.token.symbol;
  const unk = unknownKeyChecks(flags);
  if (bad.length === 0 && risk === "MEDIUM") {
    return `${sym}: MEDIUM risk. No red flags, but ${unk.length} key checks have no data yet (${unk.map((x) => x.id).join(", ")}), so it can't be cleared.`;
  }
  if (bad.length === 0) {
    return `${sym}: LOW risk on current data. No high or medium flags${unknown ? `, but ${unknown} check(s) have no data yet` : ""}. Still not financial advice; re-check before buying.`;
  }
  const list = bad.map((x) => x.title.toLowerCase()).join(", ");
  return `${sym}: ${risk} risk. ${bad.length} red flag${bad.length > 1 ? "s" : ""}: ${list}.`;
}
