import { cacheGet, cacheSet } from "./cache";
import type { OnchainResult } from "./types";

const RPC = () => process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const TTL = 60_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

function parseMint(acc: Json, slot: number | null): OnchainResult {
  if (!acc) return { ok: false, error: "Account not found on Solana mainnet" };
  const parsed = acc.data?.parsed;
  if (!parsed || parsed.type !== "mint") return { ok: false, error: "Account is not an SPL token mint" };
  const info = parsed.info ?? {};
  const exts: Json[] = info.extensions ?? [];
  const ext = (name: string) => exts.find((e) => e.extension === name)?.state;
  const fee = ext("transferFeeConfig");
  const feeBps = fee
    ? Number(fee.newerTransferFee?.transferFeeBasisPoints ?? fee.olderTransferFee?.transferFeeBasisPoints ?? 0)
    : null;
  return {
    ok: true,
    slot,
    program: acc.data?.program ?? "unknown",
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    supply: info.supply ?? null,
    decimals: typeof info.decimals === "number" ? info.decimals : null,
    extensions: exts.map((e) => String(e.extension)),
    permanentDelegate: ext("permanentDelegate")?.delegate ?? null,
    transferHookProgram: ext("transferHook")?.programId ?? null,
    transferFeeBps: feeBps,
  };
}

async function rpc(method: string, params: unknown[]): Promise<Json> {
  const res = await fetch(RPC(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(`Solana RPC: ${j.error.message ?? "error"}`);
  return j.result;
}

/**
 * Reads mint accounts straight from Solana (getMultipleAccounts, jsonParsed)
 * so mint/freeze authority and Token-2022 extensions are verified onchain.
 */
export async function getMints(mints: string[]): Promise<{ results: Map<string, OnchainResult>; cached: number; calls: number; slot: number | null }> {
  const results = new Map<string, OnchainResult>();
  const todo: string[] = [];
  let cached = 0;
  for (const m of mints) {
    const hit = cacheGet<OnchainResult>(`mint:${m}`);
    if (hit) { results.set(m, hit); cached++; } else todo.push(m);
  }
  let calls = 0;
  let slot: number | null = null;
  for (let i = 0; i < todo.length; i += 100) {
    const chunk = todo.slice(i, i + 100);
    calls++;
    try {
      const r = await rpc("getMultipleAccounts", [chunk, { encoding: "jsonParsed", commitment: "confirmed" }]);
      slot = r.context?.slot ?? slot;
      chunk.forEach((m, k) => {
        const parsed = parseMint(r.value?.[k], r.context?.slot ?? null);
        results.set(m, parsed);
        if (parsed.ok) cacheSet(`mint:${m}`, parsed, TTL);
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      chunk.forEach((m) => results.set(m, { ok: false, error: msg }));
    }
  }
  return { results, cached, calls, slot };
}
