// Stripe signature verification for this site's payment endpoints. The relay
// (POST /api/pay/relay) signs the timestamp and the raw body; the webhook signs
// the raw body alone. Both fail closed: no secret, no accepted event.
import { timingSafeEqual } from "./secure-compare.mjs";

// Stripe-Signature: t=<unix seconds>,v1=<hex hmac-sha256 over `${t}.${rawBody}`>.
// Returns null when the header is missing, malformed, unsigned, or its HMAC does
// not match — the caller answers 403 in every one of those cases.
export async function verifyStripeSignature(request, rawBody, secret) {
  if (!secret) return null;
  const header = request.headers.get("stripe-signature");
  if (!header) return null;
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const eq = part.indexOf("=");
      return eq === -1 ? [part.trim(), ""] : [part.slice(0, eq).trim(), part.slice(eq + 1).trim()];
    }),
  );
  const timestamp = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isFinite(timestamp) || !timestamp || !/^[0-9a-f]{64}$/i.test(signature ?? "")) return null;
  const expected = await hmacHex(secret, `${timestamp}.${rawBody}`);
  return timingSafeEqual(expected, signature.toLowerCase()) ? { timestamp } : null;
}

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const buf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
