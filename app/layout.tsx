import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PoolSentry · new pool alert agent",
  description: "Watches fresh Solana pools and flags risk before you ape. Data: CoinGecko API / GeckoTerminal.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
