# PoolSentry: new pool alert agent

> Watches fresh Solana pools and flags risk before you ape.

**Live demo:** https://poolsentry.netlify.app · **Demo video:** https://x.com/TheCryptoBlade/status/2132489360637321419

Built for the CoinGecko API x Superteam **Long Tail** hackathon (AI Agents track). Everything in this repo was built during the hackathon (December 2026).

PoolSentry is an agent that scans the newest pools on Solana (Base is an optional toggle) every 30 seconds. For every pool it pulls CoinGecko onchain data, reads the token's mint account straight from Solana, and runs deterministic risk rules. Each pool gets a **HIGH / MEDIUM / LOW** risk badge, a plain-English reason for every flag with the exact numbers behind it, and an **agent trace** showing every step it took and how long it took.

No LLM writes the numbers: every figure on screen comes from a CoinGecko or Solana RPC response made in that scan.

## Screenshots

| Live feed | Pool brief |
|---|---|
| ![Feed](docs/screenshots/01-feed-solana.png) | ![Brief](docs/screenshots/02-pool-brief-high.png) |
| **Onchain check + agent trace** | **Base toggle** |
| ![Trace](docs/screenshots/03-pool-brief-trace.png) | ![Base](docs/screenshots/04-base-toggle.png) |

## What it flags

| Check | Rule (defaults, editable under "rules" in the UI) | Severity |
|---|---|---|
| Thin liquidity | `reserve_in_usd` below $10,000 (or missing) | HIGH (missing = MEDIUM) |
| Unreliable liquidity | reported liquidity above 1.5x FDV | MEDIUM |
| Top holders own most of supply | top 10 wallets ≥ 80% | HIGH |
| Concentrated holders | top 10 wallets above 50% | MEDIUM |
| Developer bag | developer wallet ≥ 10% of supply | MEDIUM |
| Mint authority active | verified onchain via Solana RPC (CoinGecko field as fallback / on Base) | HIGH |
| Freeze authority active | same as above | HIGH |
| Token-2022 permanent delegate / transfer hook / transfer fee | read from the mint account's extensions | HIGH / MEDIUM / MEDIUM |
| Buys but zero sells | ≥ 10 buys and 0 sells | HIGH |
| One-sided flow | buy:sell or sell:buy ≥ 5:1 with ≥ 20 trades | MEDIUM |
| Volume from very few wallets | ≥ $5,000 volume from < 10 unique traders | HIGH |
| Volume doesn't match trader count | > $2,500 volume per trader with < 50 traders | MEDIUM |
| Volume far above liquidity | 24h volume ≥ 10x liquidity (and ≥ $10k) | MEDIUM |
| One wallet dominates trading (brief) | one wallet ≥ 50% of the last trades' volume | MEDIUM |
| Anomalous trades (brief) | CoinGecko `is_anomalous` on recent trades | MEDIUM |
| Honeypot | CoinGecko `is_honeypot = yes` | HIGH |
| Very new pool | younger than 30 minutes | LOW |

Risk = HIGH if any HIGH flag, MEDIUM if any MEDIUM flag **or** 2+ key checks (liquidity, holders, mint, freeze) had no data, otherwise LOW. Missing data is shown as "n/a" / "not indexed yet", never guessed.

## How CoinGecko API is used

All market and token data comes from the CoinGecko Pro API (onchain / GeckoTerminal endpoints), called server-side only:

- `GET /onchain/networks/{solana|base}/new_pools?include=base_token,quote_token,dex`: the feed of newest pools (liquidity, FDV, volume, buys/sells, unique buyers/sellers, pool age).
- `GET /onchain/networks/{network}/tokens/{address}/info`: holder count and distribution (top 10 %), mint/freeze authority, developer holding %, honeypot flag, launchpad progress.
- `GET /onchain/networks/{network}/pools/{address}`: fresh pool data for the full brief.
- `GET /onchain/networks/{network}/pools/{address}/trades`: recent trades, used to count unique wallets, the top wallet's share of volume and anomalous trades.

Data is attributed as **"Data: CoinGecko API / GeckoTerminal"** in the feed, in every pool brief and in the footer.

## How Solana is used

- Solana is the default and main network: the feed scans the newest **Solana** pools.
- For every Solana token the agent calls Solana RPC `getMultipleAccounts` (`jsonParsed`) on the **mint account** to verify mint authority and freeze authority **onchain** (with the slot number), instead of trusting a third-party field. If CoinGecko and the chain disagree, the onchain value wins and the brief says so.
- It also reads **Token-2022 extensions** on the mint (permanent delegate, transfer hook, transfer fee), which can let an issuer move, block or tax holders' tokens.
- Links go to Solscan for each token. Default RPC is `https://api.mainnet-beta.solana.com`; set `SOLANA_RPC_URL` to use your own.

## Run it locally

Requires Node 20+ and a CoinGecko Pro API key (the hackathon Analyst key works).

```bash
git clone https://github.com/TheCryptoBlade/poolsentry.git
cd poolsentry
npm install
cp .env.example .env.local     # then put your key in COINGECKO_API_KEY
npm run build && npm start     # or: npm run dev
```

Open http://localhost:3000. Click any pool for the full brief. Use **SOLANA / BASE** to switch networks and **rules** to change thresholds or set an alert (optional browser notification when a new pool is at or below a chosen risk level).

Plain-text scan from the terminal (with the app running):

```bash
npm run scan            # Solana
npm run scan -- base    # Base
```

### API routes

| Route | What it returns |
|---|---|
| `GET /api/feed?network=solana&minLiq=10000&maxTop10=50&minAge=30` | scan of the latest 20 pools with flags, risk and agent trace |
| `GET /api/pool/{network}/{poolAddress}` | full brief for one pool (fresh pool data + token info + trades + onchain mint) |
| `GET /api/digest?network=solana` | plain-text digest of a scan |

All API routes send `Cache-Control: no-store` so a CDN never serves one pool's data for another.

## Deploy (Netlify)

`netlify.toml` uses `@netlify/plugin-nextjs`. Set `COINGECKO_API_KEY` (and optionally `SOLANA_RPC_URL`) in the site's environment variables.

Optional autonomous mode: `netlify/functions/scheduled-scan.mts` runs every 15 minutes and posts the digest to a Discord webhook if `DISCORD_WEBHOOK_URL` is set. Without it, it does nothing.

## Project layout

```
app/                 Next.js app router (UI + API routes)
components/          Dashboard (feed, brief, settings)
lib/coingecko.ts     CoinGecko API client + parsers
lib/solana.ts        Solana RPC mint reader (authorities, Token-2022 extensions)
lib/rules.ts         deterministic risk rules
lib/agent.ts         agent steps + trace (scan feed, brief one pool)
netlify/functions/   optional scheduled Discord digest
```

## Notes

- API keys are never committed: `.env*` is git-ignored, only `.env.example` with placeholders is in the repo.
- Rule-based signals on live data. Not financial advice. DYOR.

Data: [CoinGecko API](https://www.coingecko.com/en/api) / [GeckoTerminal](https://www.geckoterminal.com)
