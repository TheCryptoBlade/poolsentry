// Prints a plain-text scan digest from a running instance.
// Usage: npm run scan -- [solana|base] [baseUrl]
const network = process.argv[2] || "solana";
const base = process.argv[3] || process.env.APP_URL || "http://localhost:3000";
const res = await fetch(`${base}/api/digest?network=${network}`);
console.log(await res.text());
if (!res.ok) process.exit(1);
