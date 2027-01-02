// Tariff Calculator's own backend: sign-in (Google), payments (Stripe hosted
// checkout), the plan-limit lookup and the contact form. Served by worker.mjs
// before the static assets, so no /api request ever reaches a page.
// Contract: .shipsite/plan/backend-contract.md.

const SESSION_COOKIE = "shipsite_session";
const LEGACY_COOKIE = "tc_session";
const BUYER_COOKIE = "tc_buyer";
const SESSION_TTL_DAYS = 30;

// Plan limits, in the pricing contract's numbers. /api/pay/plan answers these
// for any caller; free is the default, paid tiers arrive as orders.
const TIERS = {
  free: { saved_calculations: 0, csv_export: false, batch_rows: 1 },
  pro: { saved_calculations: 100, csv_export: true, batch_rows: 10 },
  business: { saved_calculations: 500, csv_export: true, batch_rows: 50 },
};

// What checkout charges, from the pricing contract: Pro $29/mo or $290/yr,
// Business $69/mo or $690/yr.
// Prices come from PLAN_CATALOG (backend/pay-fulfillment.mjs), the approved
// pricing contract: Pro $14.50 for the first 3 months then $29/mo, $290/yr;
// Business $69/mo, $690/yr.
const PRICES = PLAN_CATALOG;

import { reserveCsvExport } from "./csv-usage.mjs";
import { recordTrialTask } from "./trial-task.mjs";
import {
  paymentModeOf,
  projectIdOf,
  fulfillStripeEvent,
  PLAN_CATALOG,
} from "./pay-fulfillment.mjs";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });

const isBrowserNavigation = (request) =>
  !(request.headers.get("Sec-Fetch-Mode") === "cors" || (request.headers.get("Accept") ?? "").includes("application/json"));

const setCookie = (headers, name, value, maxAge) => {
  const parts = [`${name}=${value}`, "Path=/", "HttpOnly", "Secure", "SameSite=Lax"];
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  headers.append("Set-Cookie", parts.join("; "));
};

const readCookie = (request, name) => {
  const raw = request.headers.get("Cookie") ?? "";
  for (const part of raw.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
};

const paymentKeyFor = (env) =>
  env.SHIPSITE_ENVIRONMENT === "preview" ? env.PAYMENT_TEST_SECRET_KEY : env.PAYMENT_SECRET_KEY;

// Selling is open only when the payment key AND a platform price for every
// catalog tier are bound: checkout charges the platform's price for the tier,
// never an amount this Worker guesses.
const TIER_PRICE_VARS = ["PRO", "PRO_YEARLY", "BUSINESS", "BUSINESS_YEARLY"];
const paymentsReady = (env) =>
  Boolean(paymentKeyFor(env)) && TIER_PRICE_VARS.every((id) => Boolean(env[`${id}_PRICE_ID`]));

async function db(env) {
  if (!env.DB) throw new Error("db_not_bound");
  return env.DB;
}

// ---------- sign-in ----------

// The platform's sign-in module (lib/shipsite-auth.mjs) runs the Google
// OAuth start/callback and writes the standard rows into shipsite_sessions
// (id, token_hash = SHA-256 hex of the shipsite_session cookie token,
// user_sub, user_email, expires_at ISO). Only the session lookup, /api/auth/me
// and /api/auth/logout live here.

const sha256Hex = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

async function currentSession(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token && env.DB) {
    const tokenHash = await sha256Hex(token);
    const { results } = await env.DB.prepare(
      "SELECT s.user_email AS email, s.user_sub AS sub, i.name AS name, i.picture AS picture " +
        "FROM shipsite_sessions s LEFT JOIN shipsite_auth_identities i ON i.user_sub = s.user_sub " +
        "WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1"
    )
      .bind(tokenHash, new Date().toISOString())
      .all();
    if (results?.[0]) return results[0];
  }
  // Sessions from before the platform module (tc_session + auth_sessions) stay valid.
  const legacyId = readCookie(request, LEGACY_COOKIE);
  if (legacyId && env.DB) {
    const { results } = await env.DB.prepare("SELECT email, google_sub AS sub FROM auth_sessions WHERE id = ? AND expires_at > ?")
      .bind(legacyId, Date.now())
      .all()
      .catch(() => ({ results: [] }));
    if (results?.[0]) return results[0];
  }
  return null;
}

async function planForEmail(env, email) {
  if (!email || !env.DB) return "free";
  // A paid order bound to this buyer's email. paid_at is set by the signed
  // receipt and cleared on refund or cancellation, so unpaid and refunded
  // orders never grant a plan.
  const { results } = await env.DB.prepare(
    "SELECT tier FROM orders WHERE email = ? AND paid_at IS NOT NULL ORDER BY paid_at DESC LIMIT 1"
  )
    .bind(email)
    .all()
    .catch(() => ({ results: [] }));
  let tier = results?.[0]?.tier;
  if (!TIERS[tier]) {
    // Legacy rows keyed by the buyer's email stay valid.
    const legacy = await env.DB.prepare("SELECT tier FROM orders WHERE id = ? LIMIT 1")
      .bind(email)
      .all()
      .catch(() => ({ results: [] }));
    tier = legacy?.results?.[0]?.tier;
  }
  return TIERS[tier] ? tier : "free";
}

async function authMe(request, env) {
  const session = await currentSession(request, env);
  if (!session?.email) return json({ signedIn: false }, 401);
  const tier = await planForEmail(env, session.email);
  return json({
    signedIn: true,
    user: {
      email: session.email,
      name: session.name ?? session.email.split("@")[0],
      picture: session.picture ?? null,
    },
    plan: tier,
    subscription: tier !== "free",
  });
}

async function authLogout(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token && env.DB) {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  const legacyId = readCookie(request, LEGACY_COOKIE);
  if (legacyId && env.DB) {
    await env.DB.prepare("DELETE FROM auth_sessions WHERE id = ?").bind(legacyId).run();
  }
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  setCookie(headers, SESSION_COOKIE, "", 0);
  setCookie(headers, LEGACY_COOKIE, "", 0);
  setCookie(headers, "shipsite_session_hint", "", 0);
  if (isBrowserNavigation(request)) return new Response(null, { status: 303, headers });
  return json({ ok: true }, 200, headers);
}

// ---------- payments ----------

async function payCheckout(request, env, url) {
  if (!paymentsReady(env)) return json({ error: "payments_not_connected" }, 503);
  // The pages link checkout with the tiers' hyphenated ids (pro-yearly); the
  // catalog's ids use underscores. Only an id that normalizes onto a catalog
  // plan is accepted — anything else is rejected, never guessed.
  const planId = String(url.searchParams.get("plan") ?? "").trim().replace(/-/g, "_");
  const price = PRICES[planId];
  if (!price) return json({ error: "unknown_plan" }, 400);
  const session = await currentSession(request, env);
  if (!session?.email) {
    return new Response(null, { status: 302, headers: { Location: "/?sign_in=required", "Cache-Control": "no-store" } });
  }
  // One-time packs charge in payment mode, recurring plans in subscription
  // mode (the pricing contract's billing_mode). The project id and the order
  // key ride in the session metadata so the webhook and the relay can match
  // the event to this site's own saved checkout.
  const orderKey = crypto.randomUUID();
  const projectId = projectIdOf(env);
  // Save the pending order before redirecting to the provider, bound to the
  // signed-in buyer and this checkout's opaque order id. The webhook receipt
  // only fulfills an order that already exists here.
  const d = await db(env);
  await d
    .prepare(
      "INSERT INTO orders (id, tier, limits, created_at, email, plan, amount, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind(
      orderKey,
      price.tier,
      JSON.stringify(TIERS[price.tier]),
      Date.now(),
      session.email,
      planId,
      price.amount,
      "usd"
    )
    .run();
  // The intro offer is the payment platform's own first-period discount: the
  // catalog's regular price rides on the checkout and a first-time promotion
  // code (restricted to a customer's first purchase on Stripe) prices the
  // first cycles at the page's intro amount. A buyer who has already paid
  // here — or a plan without an intro — checks out at the regular price.
  const promoCode = price.introCycles ? env[`${planId.toUpperCase()}_INTRO_PROMO_CODE`] ?? null : null;
  const firstPurchase = promoCode
    ? ((await d.prepare("SELECT COUNT(*) AS n FROM orders WHERE email = ? AND stripe_event_id IS NOT NULL").bind(session.email).first())?.n ?? 0) === 0
    : false;
  const body = new URLSearchParams({
    mode: price.billing_mode,
    "line_items[0][quantity]": "1",
    // The approved price id for this tier (made on the payment platform with
    // this project's tags) charges the checkout; the inline price_data block
    // is only the fallback while a tier has no platform price yet.
    ...(env[`${planId.toUpperCase()}_PRICE_ID`]
      ? { "line_items[0][price]": env[`${planId.toUpperCase()}_PRICE_ID`] }
      : {
          "line_items[0][price_data][currency]": "usd",
          "line_items[0][price_data][unit_amount]": String(price.amount),
          ...(price.billing_mode === "subscription"
            ? { "line_items[0][price_data][recurring][interval]": price.interval }
            : {}),
          "line_items[0][price_data][product_data][name]": `Tariff Calculator ${planId.replace("_", " ")}`,
        }),
    ...(promoCode && firstPurchase ? { "discounts[0][promotion_code]": promoCode } : {}),
    "client_reference_id": orderKey,
    "metadata[plan]": planId,
    "metadata[buyer_email]": session.email,
    "metadata[shipsite_project_id]": projectId,
    "metadata[shipsite_order_id]": orderKey,
    "metadata[shipsite_tier_id]": price.tier,
    // The same tags ride on the subscription / payment intent so fulfillment
    // can match a webhook event even if the session's own metadata is not
    // expanded (the pricing contract's requirement for subscription mode).
    ...(price.billing_mode === "subscription"
      ? {
          "subscription_data[metadata][plan]": planId,
          "subscription_data[metadata][shipsite_project_id]": projectId,
          "subscription_data[metadata][shipsite_order_id]": orderKey,
          "subscription_data[metadata][shipsite_tier_id]": price.tier,
        }
      : {
          "payment_intent_data[metadata][plan]": planId,
          "payment_intent_data[metadata][shipsite_project_id]": projectId,
          "payment_intent_data[metadata][shipsite_order_id]": orderKey,
          "payment_intent_data[metadata][shipsite_tier_id]": price.tier,
        }),
    success_url: `${url.origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${url.origin}/pricing/`,
  });
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${paymentKeyFor(env)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) return json({ error: "checkout_failed" }, 502);
  const created = await response.json();
  const key = paymentKeyFor(env);
  const expectedMode = key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
  // A hosted checkout session must come back with a session id, the mode the
  // key bills in, and a trusted HTTPS Stripe checkout URL. Anything else is a
  // mismatch, never a redirect target.
  if (
    typeof created?.id !== "string" || !created.id ||
    created.mode !== expectedMode ||
    typeof created.url !== "string" ||
    !/^https:\/\/checkout\.stripe\.com\//.test(created.url)
  ) {
    return json({ error: "checkout_mismatch" }, 502);
  }
  // Bind the created provider session to the pending order.
  await d.prepare("UPDATE orders SET provider_session = ? WHERE id = ?").bind(created.id, orderKey).run();
  // Checkout was created for the saved pending order: record the funnel step
  // with the order digest that purchase and refund carry. Never blocks the
  // redirect if the event write fails.
  try {
    const orderDigest = await sha256Hex(orderKey);
    const props = {
      provider: "stripe",
      order_id: orderDigest,
      tier: price.tier,
      plan_id: planId,
      amount_usd: price.amount / 100,
      ...(env.SHIPSITE_EVENT_VERSION ? { site_version_id: env.SHIPSITE_EVENT_VERSION } : {}),
    };
    await d
      .prepare("INSERT INTO shipsite_events (name, path, props, sid, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind("checkout_started", "/pricing/", JSON.stringify(props), null, Date.now())
      .run();
  } catch {
    // measurement must never fail checkout
  }
  const headers = new Headers({ "Cache-Control": "no-store" });
  setCookie(headers, BUYER_COOKIE, created.id, 86400 * 7);
  // A plan link points straight at this route: a browser navigation lands on
  // the provider's hosted checkout page (303, so the GET is never replayed),
  // while a fetch/JSON caller gets the session URL.
  if (isBrowserNavigation(request)) {
    headers.set("Location", created.url);
    return new Response(null, { status: 303, headers });
  }
  return json({ url: created.url }, 200, headers);
}

async function payReturn(request, env, url) {
  const sessionId = url.searchParams.get("session_id");
  if (sessionId && paymentsReady(env)) {
    const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${paymentKeyFor(env)}` },
    });
    if (response.ok) {
      const checkout = await response.json();
      // The redirect is never a grant: it only reports the session's state.
      // The signed webhook (and the relay) fulfill through payFulfillment.
      return json({
        status: checkout.status === "complete" ? "complete" : "incomplete",
        plan: checkout.metadata?.plan ?? null,
      });
    }
  }
  return json({ status: "unknown", plan: null });
}

const timingSafeEqual = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

async function verifyStripeSignature(request, rawBody, secret) {
  const header = request.headers.get("stripe-signature");
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (!parts.t || !parts.v1) return false;
  // Stripe's freshness window: an old capture of a signature is refused.
  const stamp = Number(parts.t);
  if (!Number.isFinite(stamp) || Math.abs(Math.floor(Date.now() / 1000) - stamp) > 300) return false;
  const expected = await crypto.subtle
    .importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${parts.t}.${rawBody}`)))
    .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""));
  return timingSafeEqual(expected, parts.v1);
}

async function payWebhook(request, env) {
  const rawBody = await request.text();
  const signed = await verifyStripeSignature(request, rawBody, env.PAYMENT_WEBHOOK_SECRET);
  if (!signed) return json({ error: "invalid_signature" }, 400);
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  // The event is already signature-verified above; fulfillStripeEvent is the
  // shared grant (also used by the relay mount) and dedupes by event id.
  const out = await fulfillStripeEvent(event, env);
  if (!out) return json({ error: "fulfillment_failed" }, 500);
  return json(out, out.status);
}

async function payPlan(request, env) {
  const session = await currentSession(request, env);
  const tier = session?.email ? await planForEmail(env, session.email) : "free";
  return json({ tier, limits: TIERS[tier] });
}

async function payStatus(request, env) {
  const key = paymentKeyFor(env);
  const mode = key && (key.startsWith("sk_live_") || key.startsWith("rk_live_")) ? "live" : key ? "test" : "setup";
  const products = Object.fromEntries(Object.keys(PRICES).map((id) => [id, env[`${id.toUpperCase()}_PRICE_ID`] ?? null]));
  return json({
    keysBound: Boolean(key),
    mode,
    ready: paymentsReady(env),
    project: env.SHIPSITE_PROJECT_ID ?? null,
    products,
  });
}

async function payPortal(request, env) {
  const session = await currentSession(request, env);
  const buyer = readCookie(request, BUYER_COOKIE);
  if (!session?.email && !buyer) return json({ error: "sign_in_required" }, 401);
  if (!paymentsReady(env)) return json({ error: "payments_not_connected" }, 503);
  const url = new URL(request.url);
  const response = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${paymentKeyFor(env)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      customer: session?.email ?? "",
      return_url: `${url.origin}/pricing/`,
    }),
  });
  if (!response.ok) return json({ error: "portal_failed" }, 502);
  const created = await response.json();
  return json({ url: created.url });
}

// ---------- contact ----------

async function contactSubmit(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  const email = String(body.email ?? "").trim();
  const message = String(body.message ?? "").trim();
  const name = String(body.name ?? "").trim();
  const path = String(body.path ?? "").slice(0, 300);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "invalid_email" }, 400);
  if (!message || message.length > 5000) return json({ error: "invalid_message" }, 400);
  const d = await db(env);
  // Rate limit: at most 5 messages per address per hour. The table stores the
  // message in `payload` JSON (owner-accounts.md), so the address is matched
  // inside it.
  const { results: recent } = await d
    .prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE created_at > ? AND json_extract(payload, '$.email') = ?")
    .bind(new Date(Date.now() - 3600000).toISOString(), email)
    .all();
  if ((recent?.[0]?.n ?? 0) >= 5) return json({ error: "rate_limited" }, 429);
  // The Studio inbox reads `payload` (a JSON object with name, email, message
  // and the other fields the form carries) and `path` (the page it came from);
  // id is "msg_" + 16 lowercase hex, created_at an ISO time.
  const payload = { email, message };
  if (name) payload.name = name;
  if (path) payload.path = path;
  const id = `msg_${[...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;
  await d
    .prepare("INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, path || null, JSON.stringify(payload), new Date().toISOString())
    .run();
  return json({ ok: true });
}

// ---------- payment relay ----------

// The relay is a second delivery path for the same payment events. The
// signature is over `timestamp.rawBody` with OWNER_RELAY_SECRET; without the
// secret the route fails closed (403) and no event is touched.
async function verifyRelaySignature(request, rawBody, secret) {
  const header = request.headers.get("stripe-signature");
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (!parts.t || !parts.v1) return false;
  // Freshness: the signature must carry a timestamp near now (Stripe's own
  // five-minute window), so a captured header cannot be replayed later.
  const stamp = Number(parts.t);
  if (!Number.isFinite(stamp) || Math.abs(Math.floor(Date.now() / 1000) - stamp) > 300) return false;
  const expected = await crypto.subtle
    .importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${parts.t}.${rawBody}`)))
    .then((buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""));
  return timingSafeEqual(expected, parts.v1);
}

// Probe: a signed, side-effect-free handshake. Only the approved project and
// host answer 204; either mismatch is 403. Probes never read or write
// business data.
async function relayProbe(request, env, rawBody) {
  if (!(await verifyRelaySignature(request, rawBody, env.OWNER_RELAY_SECRET))) {
    return json({ error: "invalid_signature" }, 403);
  }
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_body" }, 403);
  }
  if (payload?.type !== "shipsite.relay.probe") return json({ error: "unknown_event" }, 403);
  // The two fields are compared to the configured project and this site's own
  // hostname (no scheme) — never to values inferred from the probe.
  if (String(payload?.project ?? "") !== projectIdOf(env)) return json({ error: "project_mismatch" }, 403);
  if (String(payload?.host ?? "") !== "tariff-calculator.net") return json({ error: "host_mismatch" }, 403);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Shipsite-Relay-Host": "tariff-calculator.net",
  };
  return new Response(null, { status: 204, headers });
}

async function payRelay(request, env) {
  const rawBody = await request.text();
  if (!(await verifyRelaySignature(request, rawBody, env.OWNER_RELAY_SECRET))) {
    return json({ error: "invalid_signature" }, 403);
  }
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_body" }, 403);
  }
  if (payload?.type === "shipsite.relay.probe") return relayProbe(request, env, rawBody);
  // Already verified with OWNER_RELAY_SECRET above; the shared grant dedupes
  // against the webhook path by Stripe event id / order effect.
  const out = await fulfillStripeEvent(payload, env);
  if (!out) return json({ error: "fulfillment_failed" }, 500);
  return json(out, out.status);
}

export { payRelay, payStatus, authMe, authLogout };

// ---------- measurement ----------

// The kit posts {name, path, props, sid} (sid may be empty in aggregate mode).
// Stored for the funnel; sid and attempt_id are dropped outside "session" mode.
async function siteEvents(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  const events = Array.isArray(body?.events) ? body.events : [body];
  const linking = env.SHIPSITE_MEASURE_MODE === "session";
  const rows = [];
  for (const raw of events.slice(0, 20)) {
    const name = String(raw?.name ?? "");
    if (name === "trial_task") continue;
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(name)) continue;
    const path = String(raw?.path ?? "/").slice(0, 300);
    const props = {};
    for (const [field, value] of Object.entries(raw?.props ?? {})) {
      if (field === "__proto__") continue;
      if (typeof value === "string" || typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value))) props[field] = value;
    }
    // The build that rendered the page (the shipsite-version meta tag) is
    // attribution, not an identifier: it is kept in every mode so a
    // production page view can be tied to its release. Only a valid
    // ver_… marker is stored; anything else the caller sent is dropped.
    if (typeof props.site_version_id === "string" &&
        /^ver_[a-zA-Z0-9_.-]{1,124}$/.test(props.site_version_id)) {
      props.site_version_id = props.site_version_id;
    } else delete props.site_version_id;
    if (!linking) {
      for (const field of Object.keys(props)) {
        if (/^(sid|shipsite_sid|session_?id|attempt_?id|ref|sfr|shipsite_ref)$/i.test(field)) delete props[field];
      }
    }
    rows.push([name, path, JSON.stringify(props), linking ? String(raw?.sid ?? "").slice(0, 64) || null : null, Date.now()]);
  }
  if (rows.length && env.DB) {
    const d = await db(env);
    await d.batch(
      rows.map((r) =>
        d.prepare("INSERT INTO shipsite_events (name, path, props, sid, created_at) VALUES (?, ?, ?, ?, ?)").bind(...r)
      )
    );
  }
  return json({ ok: true });
}

// ---------- CSV export ----------
async function exportCsvReserve(request, env) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json({ ok: false, error: "origin" }, 403);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) return json({ ok: false, error: "json_required" }, 415);
  if (!env.DB) return json({ ok: false, error: "db_unavailable" }, 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId) || Object.keys(body).length !== 1) {
    return json({ ok: false, error: "invalid_request" }, 400);
  }
  try {
    const session = await currentSession(request, env);
    if (!session?.email) return json({ ok: false, error: "sign_in_required" }, 401);
    // Same entitlement as the authenticated plan endpoint. Neither a client
    // plan string nor a payment creation timestamp determines this grant.
    const plan = await (await payPlan(request, env)).json();
    if (plan?.limits?.csv_export !== true) {
      // Free accounts have no export allowance: settled as a free-access,
      // errored job (0 per 30 days), never inferred from plan or price.
      await recordTrialTask(env, { requestId: body.requestId, access: "free", outcome: "error", costMicros: 0, allowance: 0, hit: false });
      return json({ ok: false, error: "not_entitled" }, 403);
    }
    const reservation = await reserveCsvExport(env.DB, session.email, plan.tier, body.requestId);
    if (reservation.ok !== true) {
      // The paid entitlement is reserved, so this job reached its allowance.
      await recordTrialTask(env, { requestId: body.requestId, access: "paid", outcome: "error", costMicros: 0, allowance: null, hit: reservation.error === "exceeded" });
      return json(reservation, reservation.status);
    }
    // Reserved grant, deduplicated by requestId: one usable delivery, and
    // the computation itself costs the server nothing (0 USD millionths).
    await recordTrialTask(env, { requestId: body.requestId, access: "paid", outcome: "ok", costMicros: 0, allowance: null, hit: false });
    return json(reservation, 200);
  } catch {
    return json({ ok: false, error: "db_unavailable" }, 503);
  }
}
// ---------- legacy Google OAuth (used only when handleShipsiteAuth has no broker bound) ----------

const googleConfigured = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

const decodeIdToken = (idToken) => {
  const part = (idToken ?? "").split(".")[1] ?? "";
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4)));
};

const degrade = (request, headers, status) => {
  if (isBrowserNavigation(request)) {
    headers.set("Location", "/?sign_in=google_auth_not_configured");
    return new Response(null, { status: 302, headers });
  }
  return json({ error: "google_auth_not_configured" }, status);
};

async function googleConfig(request, env) {
  return json({ sign_in_ready: googleConfigured(env) }, 200);
}

async function googleAuthStart(request, env, url) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!googleConfigured(env)) return degrade(request, headers, 409);
  const state = crypto.randomUUID().replace(/-/g, "");
  setCookie(headers, "tc_oauth_state", state, 600);
  const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorize.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", "openid email profile");
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("prompt", "select_account");
  headers.set("Location", authorize.toString());
  return new Response(null, { status: 302, headers });
}

async function googleAuthCallback(request, env, url) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!googleConfigured(env)) return degrade(request, headers, 409);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || state !== readCookie(request, "tc_oauth_state")) {
    headers.set("Location", "/?sign_in=failed");
    return new Response(null, { status: 302, headers });
  }
  let claims;
  try {
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${new URL(request.url).origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });
    if (!token.ok) throw new Error(`token_${token.status}`);
    claims = decodeIdToken((await token.json()).id_token);
  } catch {
    headers.set("Location", "/?sign_in=failed");
    return new Response(null, { status: 302, headers });
  }
  if (!claims?.sub) {
    headers.set("Location", "/?sign_in=failed");
    return new Response(null, { status: 302, headers });
  }
  const sessionId = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const expiresAt = Date.now() + 30 * 86400000;
  try {
    await env.DB.prepare("INSERT INTO auth_sessions (id, google_sub, email, expires_at) VALUES (?, ?, ?, ?)")
      .bind(sessionId, claims.sub, claims.email ?? null, expiresAt).run();
  } catch {
    headers.set("Location", "/?sign_in=failed");
    return new Response(null, { status: 302, headers });
  }
  setCookie(headers, LEGACY_COOKIE, sessionId, 30 * 86400);
  setCookie(headers, "tc_oauth_state", "", 0);
  headers.set("Location", "/?signed_in=1");
  return new Response(null, { status: 302, headers });
}

// ---------- router ----------

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  try {
    switch (`${request.method} ${path}`) {
      // Legacy Google OAuth handlers (used when handleShipsiteAuth has no
      // broker bound; handleShipsiteAuth is mounted above handleApi and wins).
      case "GET /api/auth/config":
        return await googleConfig(request, env);
      case "GET /api/auth/google/start":
        return await googleAuthStart(request, env, url);
      case "GET /api/auth/google/callback":
        return await googleAuthCallback(request, env, url);
      case "GET /api/auth/me":
        return await authMe(request, env);
      case "POST /api/auth/logout":
        return await authLogout(request, env);
      case "GET /api/pay/checkout":
        return await payCheckout(request, env, url);
      case "GET /api/pay/return":
        return await payReturn(request, env, url);
      case "POST /api/pay/webhook":
        return await payWebhook(request, env);
      case "POST /api/pay/relay":
        return await payRelay(request, env);
      case "GET /api/pay/status":
        return await payStatus(request, env);
      case "GET /api/pay/plan":
        return await payPlan(request, env);
      case "GET /api/pay/portal":
        return await payPortal(request, env, url);
      case "POST /api/_site/contact":
        return await contactSubmit(request, env);
      case "POST /api/_site/events":
        return await siteEvents(request, env);
      case "POST /api/export/csv":
        return await exportCsvReserve(request, env);
      default:
        return json({ error: "not_found" }, 404);
    }
  } catch (error) {
    console.error(`api-error:${path}: ${error?.message ?? error}`);
    return json({ error: "internal_error" }, 500);
  }
}
