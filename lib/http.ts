import { NextResponse } from "next/server";
import { MissingKeyError } from "./coingecko";

export const NO_STORE = {
  "Cache-Control": "no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store",
};

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export function errorJson(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  return json({ error: message }, e instanceof MissingKeyError ? 500 : 502);
}
