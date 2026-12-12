import type { FeedResponse } from "./types";
import { fmtAge, fmtUsd } from "./util";

/** Plain-text digest of a scan, used by /api/digest and the scheduled alert function. */
export function digest(feed: FeedResponse, max = 10): string {
  const c = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  feed.pools.forEach((p) => c[p.risk]++);
  const lines = [
    `New pool scan · ${feed.network} · ${feed.fetchedAt}`,
    `${feed.pools.length} pools: ${c.HIGH} HIGH, ${c.MEDIUM} MEDIUM, ${c.LOW} LOW`,
    "",
  ];
  for (const a of feed.pools.slice(0, max)) {
    const bad = a.flags.filter((f) => f.severity === "high" || f.severity === "medium").map((f) => f.title.toLowerCase());
    lines.push(`[${a.risk}] ${a.pool.name} (${a.pool.dex}) · liq ${fmtUsd(a.pool.liquidityUsd)} · age ${fmtAge(a.pool.ageMinutes)}${bad.length ? ` · ${bad.join("; ")}` : ""}`);
  }
  lines.push("", feed.attribution, "Not financial advice.");
  return lines.join("\n");
}
