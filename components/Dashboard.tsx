"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { BriefResponse, FeedResponse, NetworkId, PoolAssessment, RiskLevel, Thresholds } from "@/lib/types";
import { fmtAge, fmtPct, fmtUsd, short } from "@/lib/util";

const DEFAULTS: Thresholds = { minLiquidityUsd: 10000, maxTop10Pct: 50, minAgeMinutes: 30 };
const REFRESH_S = 30;
const RANK: Record<RiskLevel, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 };

type AlertRule = { maxRisk: RiskLevel | "OFF"; notify: boolean };

function qs(t: Thresholds) {
  return `minLiq=${t.minLiquidityUsd}&maxTop10=${t.maxTop10Pct}&minAge=${t.minAgeMinutes}`;
}

function Attribution() {
  return (
    <div className="attr">
      Data: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> /{" "}
      <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a>
    </div>
  );
}

function Auth({ a }: { a: PoolAssessment }) {
  const get = (id: "mint" | "freeze") => {
    const f = a.flags.find((x) => x.id === id);
    if (!f) return <span className="u">?</span>;
    if (f.severity === "high") return <span className="y">ON</span>;
    if (f.severity === "pass") return <span className="n">off</span>;
    return <span className="u">?</span>;
  };
  return (
    <span className="auth">
      {get("mint")} / {get("freeze")}
    </span>
  );
}

export default function Dashboard() {
  const sp = useSearchParams();
  const router = useRouter();
  const [network, setNetwork] = useState<NetworkId>(sp.get("network") === "base" ? "base" : "solana");
  const [thresholds, setThresholds] = useState<Thresholds>(DEFAULTS);
  const [draft, setDraft] = useState<Thresholds>(DEFAULTS);
  const [alertRule, setAlertRule] = useState<AlertRule>({ maxRisk: "OFF", notify: false });
  const [showSettings, setShowSettings] = useState(false);
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [feedErr, setFeedErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [auto, setAuto] = useState(true);
  const [countdown, setCountdown] = useState(REFRESH_S);
  const [filter, setFilter] = useState<"ALL" | RiskLevel>("ALL");
  const [selected, setSelected] = useState<string | null>(sp.get("pool"));
  const [brief, setBrief] = useState<BriefResponse | null>(null);
  const [briefErr, setBriefErr] = useState<string | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const seen = useRef<Set<string>>(new Set());
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const loaded = useRef(false);

  // restore settings
  useEffect(() => {
    try {
      const t = JSON.parse(localStorage.getItem("ps.thresholds") || "null");
      if (t) { setThresholds(t); setDraft(t); }
      const r = JSON.parse(localStorage.getItem("ps.alert") || "null");
      if (r) setAlertRule(r);
    } catch {}
    loaded.current = true;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/feed?network=${network}&${qs(thresholds)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || res.statusText);
      const data = j as FeedResponse;
      const newIds = new Set<string>();
      const first = seen.current.size === 0;
      for (const p of data.pools) {
        const id = `${data.network}:${p.pool.address}`;
        if (!seen.current.has(id)) { if (!first) newIds.add(id); seen.current.add(id); }
      }
      setFreshIds(newIds);
      setFeed(data);
      setFeedErr(null);
      if (alertRule.notify && alertRule.maxRisk !== "OFF" && typeof Notification !== "undefined" && Notification.permission === "granted") {
        const hits = data.pools.filter((p) => newIds.has(`${data.network}:${p.pool.address}`) && RANK[p.risk] <= RANK[alertRule.maxRisk as RiskLevel]);
        for (const h of hits.slice(0, 3)) new Notification(`${h.risk} · ${h.pool.name}`, { body: h.summary });
      }
    } catch (e) {
      setFeedErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      setCountdown(REFRESH_S);
    }
  }, [network, thresholds, alertRule]);

  useEffect(() => { load(); }, [network, thresholds]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) { load(); return REFRESH_S; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [auto, load]);

  // brief
  useEffect(() => {
    if (!selected) { setBrief(null); return; }
    let cancel = false;
    setBriefLoading(true);
    setBriefErr(null);
    fetch(`/api/pool/${network}/${selected}?${qs(thresholds)}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j as BriefResponse; })
      .then((j) => { if (!cancel) setBrief(j); })
      .catch((e) => { if (!cancel) { setBrief(null); setBriefErr(e.message); } })
      .finally(() => { if (!cancel) setBriefLoading(false); });
    return () => { cancel = true; };
  }, [selected, network, thresholds]);

  const pick = (addr: string | null) => {
    setSelected(addr);
    const p = new URLSearchParams();
    if (network !== "solana") p.set("network", network);
    if (addr) p.set("pool", addr);
    router.replace(p.toString() ? `/?${p}` : "/", { scroll: false });
  };

  const switchNet = (n: NetworkId) => {
    if (n === network) return;
    seen.current = new Set();
    setFeed(null);
    setNetwork(n);
    pick(null);
  };

  const rows = useMemo(() => (feed?.pools ?? []).filter((p) => filter === "ALL" || p.risk === filter), [feed, filter]);
  const counts = useMemo(() => {
    const c = { HIGH: 0, MEDIUM: 0, LOW: 0 };
    feed?.pools.forEach((p) => c[p.risk]++);
    return c;
  }, [feed]);
  const alertHits = alertRule.maxRisk === "OFF" ? 0 : (feed?.pools ?? []).filter((p) => RANK[p.risk] <= RANK[alertRule.maxRisk as RiskLevel]).length;

  const saveSettings = async () => {
    setThresholds(draft);
    localStorage.setItem("ps.thresholds", JSON.stringify(draft));
    localStorage.setItem("ps.alert", JSON.stringify(alertRule));
    if (alertRule.notify && typeof Notification !== "undefined" && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    setShowSettings(false);
  };

  return (
    <>
      <header className="top">
        <div className="brand"><b>POOLSENTRY</b><span>new pool alert agent</span></div>
        <div className="seg">
          <button className={network === "solana" ? "on" : ""} onClick={() => switchNet("solana")}>SOLANA</button>
          <button className={network === "base" ? "on" : ""} onClick={() => switchNet("base")}>BASE</button>
        </div>
        {alertHits > 0 && <span className="alertpill">{alertHits} match your alert rule</span>}
        <div className="status">
          <span><i className={`pulse ${auto ? "" : "off"}`} />{loading ? "scanning…" : auto ? `next scan ${countdown}s` : "paused"}</span>
          {feed && <span>last {new Date(feed.fetchedAt).toLocaleTimeString()} · {feed.totalMs}ms</span>}
          <button className="btn" onClick={() => setAuto(!auto)}>{auto ? "pause" : "resume"}</button>
          <button className="btn" onClick={() => load()}>scan now</button>
          <button className="btn" onClick={() => { setDraft(thresholds); setShowSettings(!showSettings); }}>rules</button>
        </div>
      </header>

      {showSettings && (
        <div className="settings">
          <div className="mono" style={{ color: "var(--amber)", fontSize: 12 }}>RISK RULES</div>
          <label>Min liquidity (USD)</label>
          <input type="number" value={draft.minLiquidityUsd} onChange={(e) => setDraft({ ...draft, minLiquidityUsd: Number(e.target.value) })} />
          <label>Max top-10 holder share (%)</label>
          <input type="number" value={draft.maxTop10Pct} onChange={(e) => setDraft({ ...draft, maxTop10Pct: Number(e.target.value) })} />
          <label>Min pool age (minutes)</label>
          <input type="number" value={draft.minAgeMinutes} onChange={(e) => setDraft({ ...draft, minAgeMinutes: Number(e.target.value) })} />
          <label>Alert me when a new pool is at most</label>
          <select value={alertRule.maxRisk} onChange={(e) => setAlertRule({ ...alertRule, maxRisk: e.target.value as AlertRule["maxRisk"] })}>
            <option value="OFF">off</option>
            <option value="LOW">LOW risk</option>
            <option value="MEDIUM">MEDIUM risk</option>
          </select>
          <label style={{ display: "flex", gap: 8, alignItems: "center", textTransform: "none" }}>
            <input type="checkbox" style={{ width: "auto" }} checked={alertRule.notify} onChange={(e) => setAlertRule({ ...alertRule, notify: e.target.checked })} />
            browser notification
          </label>
          <div className="row2">
            <button className="btn" onClick={saveSettings}>apply</button>
            <button className="btn" onClick={() => setDraft(DEFAULTS)}>defaults</button>
            <button className="btn" onClick={() => setShowSettings(false)}>close</button>
          </div>
        </div>
      )}

      <main className="main">
        <section className="feed">
          <div className="feedhead">
            <span>latest {network} pools · {feed?.pools.length ?? 0} scanned · {counts.HIGH} high / {counts.MEDIUM} med / {counts.LOW} low</span>
            <span className="filters">
              {(["ALL", "HIGH", "MEDIUM", "LOW"] as const).map((f) => (
                <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f.toLowerCase()}</button>
              ))}
            </span>
          </div>
          {feedErr && <div className="err">scan failed: {feedErr}</div>}
          {!feed && !feedErr && <div className="empty" style={{ padding: 20 }}>scanning new pools…</div>}
          {feed && (
            <table>
              <thead>
                <tr>
                  <th>pool</th>
                  <th className="num">age</th>
                  <th className="num">liq</th>
                  <th className="num">vol 24h</th>
                  <th className="num">b / s</th>
                  <th className="num">top10</th>
                  <th>mint/frz</th>
                  <th>risk</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const id = `${feed.network}:${a.pool.address}`;
                  const bad = a.flags.filter((f) => f.severity === "high" || f.severity === "medium");
                  return (
                    <tr key={id} className={`row ${selected === a.pool.address ? "sel" : ""} ${freshIds.has(id) ? "fresh" : ""}`} onClick={() => pick(a.pool.address)}>
                      <td>
                        <div className="pair">
                          {a.pool.token.image ? <img src={a.pool.token.image} alt="" /> : <div className="ph" />}
                          <div style={{ minWidth: 0 }}>
                            <div className="nm">{a.pool.name}</div>
                            <div className="sub">{a.pool.dex}</div>
                            <div className="chips">
                              {bad.slice(0, 3).map((f) => <span key={f.id} className={`chip ${f.severity}`}>{f.title.toLowerCase()}</span>)}
                              {bad.length > 3 && <span className="chip">+{bad.length - 3}</span>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="num">{fmtAge(a.pool.ageMinutes)}</td>
                      <td className="num">{fmtUsd(a.pool.liquidityUsd)}</td>
                      <td className="num">{fmtUsd(a.pool.volumeUsd.h24)}</td>
                      <td className="num">{a.pool.tx.h24 ? `${a.pool.tx.h24.buys}/${a.pool.tx.h24.sells}` : "n/a"}</td>
                      <td className="num">{a.info?.top10Pct != null ? fmtPct(a.info.top10Pct, 0) : "n/a"}</td>
                      <td><Auth a={a} /></td>
                      <td><span className={`badge ${a.risk}`}>{a.risk}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <div style={{ padding: "4px 16px 14px" }}>
            <Attribution />
            {feed && (
              <details className="attr" style={{ marginTop: 8 }}>
                <summary>scan trace ({feed.trace.length} steps, {feed.totalMs}ms)</summary>
                <div className="trace" style={{ marginTop: 8 }}>
                  {feed.trace.map((t, i) => (
                    <div className="ln" key={i}>
                      <span className={t.status}>{t.status === "ok" ? "✓" : t.status === "error" ? "✗" : "·"}</span>
                      <span>{t.step}</span>
                      <span className="ms">{t.ms}ms</span>
                      <span className="d">{t.detail}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        </section>

        <section className="brief">
          {!selected && (
            <div className="empty">
              {">"} click a pool to run a full brief<br />
              {">"} the agent re-fetches pool, token info and recent trades from CoinGecko,<br />
              {"  "}reads the mint account on Solana, then applies the risk rules<br />
              {">"} every number below comes from those calls
              <Attribution />
            </div>
          )}
          {selected && briefLoading && !brief && <div className="empty">running brief for {short(selected, 6)}…</div>}
          {selected && briefErr && <div className="err">brief failed: {briefErr}</div>}
          {brief && brief.pool.address === selected && <Brief b={brief} loading={briefLoading} />}
        </section>
      </main>
      <footer className="foot">
        <span>Rule-based checks on live data. Not financial advice. DYOR.</span>
        <span>Data: <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> / <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a> · onchain: Solana RPC</span>
      </footer>
    </>
  );
}

function Brief({ b, loading }: { b: BriefResponse; loading: boolean }) {
  const p = b.pool;
  const order = { high: 0, medium: 1, low: 2, info: 3, pass: 4 } as const;
  const flags = [...b.flags].sort((x, y) => order[x.severity] - order[y.severity]);
  const tx = p.tx.h24;
  const oc = b.onchain && b.onchain.ok ? b.onchain : null;
  return (
    <div style={{ opacity: loading ? 0.6 : 1 }}>
      <div className="bhead">
        {p.token.image ? <img src={p.token.image} alt="" /> : <div className="ph" />}
        <div>
          <h2>{p.name} <span className={`badge ${b.risk}`} style={{ verticalAlign: "middle", marginLeft: 6 }}>{b.risk}</span></h2>
          <div className="sub">{p.dex} · pool {short(p.address, 6)} · token {short(p.token.address, 6)}</div>
        </div>
      </div>

      <div className={`verdict ${b.risk}`}>{b.summary}</div>

      <div className="grid">
        <div><label>liquidity</label><span>{fmtUsd(p.liquidityUsd)}</span></div>
        <div><label>age</label><span>{fmtAge(p.ageMinutes)}</span></div>
        <div><label>fdv</label><span>{fmtUsd(p.fdvUsd)}</span></div>
        <div><label>vol 24h</label><span>{fmtUsd(p.volumeUsd.h24)}</span></div>
        <div><label>buys / sells</label><span>{tx ? `${tx.buys} / ${tx.sells}` : "n/a"}</span></div>
        <div><label>unique traders</label><span>{tx?.uniqueTraders ?? "n/a"}</span></div>
        <div><label>top 10 holders</label><span>{fmtPct(b.info?.top10Pct)}</span></div>
        <div><label>holders</label><span>{b.info?.holdersCount?.toLocaleString("en-US") ?? "n/a"}</span></div>
        <div><label>price</label><span>{fmtUsd(p.priceUsd)}</span></div>
      </div>

      <h3>flags · {b.counts.high} high · {b.counts.medium} med · {b.counts.low} low · {b.counts.pass} passed</h3>
      {flags.map((f) => (
        <div className="flag" key={f.id}>
          <span className={`sev ${f.severity}`}>{f.severity.toUpperCase()}</span>
          <div><b>{f.title}</b><p>{f.detail}</p><div className="src">source: {f.source}</div></div>
        </div>
      ))}

      {b.network === "solana" && (
        <>
          <h3>onchain mint (solana rpc)</h3>
          {oc ? (
            <div className="trace">
              <div>program: {oc.program}</div>
              <div>mintAuthority: <span className={oc.mintAuthority ? "error" : "ok"}>{oc.mintAuthority ?? "null"}</span></div>
              <div>freezeAuthority: <span className={oc.freezeAuthority ? "error" : "ok"}>{oc.freezeAuthority ?? "null"}</span></div>
              <div>decimals: {oc.decimals ?? "n/a"} · slot: {oc.slot ?? "n/a"}</div>
              {oc.extensions.length > 0 && <div>token-2022 extensions: {oc.extensions.join(", ")}</div>}
            </div>
          ) : (
            <div className="err" style={{ padding: 0 }}>{b.onchain && !b.onchain.ok ? b.onchain.error : "not available"}</div>
          )}
        </>
      )}

      {b.trades && b.trades.sampled > 0 && (
        <>
          <h3>recent trades</h3>
          <div className="trace">
            <div>{b.trades.sampled} trades sampled · {b.trades.uniqueWallets} wallets · {fmtUsd(b.trades.totalVolumeUsd)} volume</div>
            <div>top wallet {short(b.trades.topWallet)}: {fmtPct(b.trades.topWalletSharePct)} of sampled volume · anomalous: {b.trades.anomalous}</div>
          </div>
        </>
      )}

      <h3>agent trace · {b.totalMs}ms</h3>
      <div className="trace">
        {b.trace.map((t, i) => (
          <div className="ln" key={i}>
            <span className={t.status}>{t.status === "ok" ? "✓" : t.status === "error" ? "✗" : "·"}</span>
            <span>{t.step}</span>
            <span className="ms">{t.ms}ms</span>
            <span className="d">{t.detail}</span>
          </div>
        ))}
      </div>
      <div className="dim mono" style={{ fontSize: 11, marginTop: 6 }}>brief generated {new Date(b.fetchedAt).toLocaleString()}</div>

      <div className="links">
        {b.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
      </div>
      <Attribution />
    </div>
  );
}
