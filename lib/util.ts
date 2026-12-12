export const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e4) return `$${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  if (abs >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (abs === 0) return "$0";
  if (abs >= 0.01) return `$${n.toFixed(2)}`;
  return `$${n.toPrecision(3)}`;
}

export function fmtPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return `${n.toFixed(digits)}%`;
}

export function fmtAge(min: number | null | undefined): string {
  if (min === null || min === undefined) return "n/a";
  if (min < 1) return "<1m";
  if (min < 60) return `${Math.floor(min)}m`;
  if (min < 60 * 48) return `${Math.floor(min / 60)}h ${Math.floor(min % 60)}m`;
  return `${Math.floor(min / 1440)}d`;
}

export const short = (a: string | null | undefined, n = 4) =>
  !a ? "" : a.length <= n * 2 + 1 ? a : `${a.slice(0, n)}…${a.slice(-n)}`;

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}
