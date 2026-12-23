// Tariff Calculator's own backend: sign-in (Google), payments (Stripe hosted
// checkout), the plan-limit lookup and the contact form. Served by worker.mjs
// before the static assets, so no /api request ever reaches a page.
// Contract: .shipsite/plan/backend-contract.md.

const SESSION_COOKIE = "tc_session";
const OAUTH_STATE_COOKIE = "tc_oauth_state";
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
import {
  paymentModeOf,
  projectIdOf,
  payFulfillment,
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

const googleReady = (env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const paymentsReady = (env) => Boolean(paymentKeyFor(env));

async function db(env) {
  if (!env.DB) throw new Error("db_not_bound");
  return env.DB;
}

// ---------- sign-in ----------

async function currentSession(request, env) {
  const id = readCookie(request, SESSION_COOKIE);
  if (!id || !env.DB) return null;
  const { results } = await env.DB.prepare("SELECT email FROM auth_sessions WHERE id = ? AND expires_at > ?")
    .bind(id, Date.now())
    .all();
  return results?.[0] ?? null;
}

async function authConfig(request, env) {
  return json({ sign_in_ready: googleReady(env) });
}

async function authStart(request, env, url) {
  if (!googleReady(env)) {
    if (isBrowserNavigation(request)) {
      return new Response(null, { status: 302, headers: { Location: "/?sign_in=google_auth_not_configured", "Cache-Control": "no-store" } });
    }
    return json({ error: "google_auth_not_configured" }, 409);
  }
  const origin = url.origin;
  const state = crypto.randomUUID();
  const headers = new Headers({
    Location:
      "https://accounts.google.com/o/oauth2/v2/auth?response_type=code&scope=openid%20email&prompt=select_account" +
      `&client_id=${encodeURIComponent(env.GOOGLE_CLIENT_ID)}` +
      `&redirect_uri=${encodeURIComponent(`${origin}/api/auth/google/callback`)}` +
      `&state=${encodeURIComponent(state)}`,
    "Cache-Control": "no-store",
  });
  setCookie(headers, OAUTH_STATE_COOKIE, state, 600);
  return new Response(null, { status: 302, headers });
}

function decodeIdTokenPayload(token) {
  try {
    const [, payload] = token.split(".");
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
}

async function authCallback(request, env, url) {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const stateCookie = readCookie(request, OAUTH_STATE_COOKIE);
  if (!googleReady(env) || !code || !state || state !== stateCookie) {
    return new Response(null, { status: 302, headers: { Location: "/?sign_in=google_error", "Cache-Control": "no-store" } });
  }
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${url.origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenResponse.ok) {
    return new Response(null, { status: 302, headers: { Location: "/?sign_in=google_error", "Cache-Control": "no-store" } });
  }
  const tokens = await tokenResponse.json();
  const claims = decodeIdTokenPayload(tokens.id_token);
  if (!claims?.sub) {
    return new Response(null, { status: 302, headers: { Location: "/?sign_in=google_error", "Cache-Control": "no-store" } });
  }
  const sessionId = crypto.randomUUID();
  await db(env).then((d) =>
    d.prepare("INSERT INTO auth_sessions (id, google_sub, email, expires_at) VALUES (?, ?, ?, ?)")
      .bind(sessionId, claims.sub, claims.email ?? null, Date.now() + SESSION_TTL_DAYS * 86400000)
      .run()
  );
  const headers = new Headers({ Location: "/", "Cache-Control": "no-store" });
  setCookie(headers, SESSION_COOKIE, sessionId, SESSION_TTL_DAYS * 86400);
  setCookie(headers, OAUTH_STATE_COOKIE, "", 0);
  return new Response(null, { status: 302, headers });
}

async function authMe(request, env) {
  const session = await currentSession(request, env);
  return json({ email: session?.email ?? null });
}

async function authLogout(request, env) {
  const id = readCookie(request, SESSION_COOKIE);
  if (id && env.DB) {
    await env.DB.prepare("DELETE FROM auth_sessions WHERE id = ?").bind(id).run();
  }
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  setCookie(headers, SESSION_COOKIE, "", 0);
  return json({ ok: true }, 200, headers);
}

// ---------- payments ----------

async function payCheckout(request, env, url) {
  if (!paymentsReady(env)) return json({ error: "payments_not_connected" }, 503);
  const plan = url.searchParams.get("plan");
  const price = PRICES[plan];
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
  const body = new URLSearchParams({
    mode: price.billing_mode,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(price.amount),
    ...(price.billing_mode === "subscription"
      ? { "line_items[0][price_data][recurring][interval]": price.interval }
      : {}),
    "line_items[0][price_data][product_data][name]": `Tariff Calculator ${plan.replace("_", " ")}`,
    "client_reference_id": session.email,
    "metadata[plan]": plan,
    "metadata[shipsite_project_id]": projectId,
    "metadata[shipsite_order_id]": orderKey,
    "metadata[shipsite_tier_id]": price.tier,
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
  const headers = new Headers({ "Cache-Control": "no-store" });
  setCookie(headers, BUYER_COOKIE, created.id, 86400 * 7);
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
  const result = await payFulfillment(event, env, { provider: "stripe" });
  return json({ received: true, ...result }, result.status);
}

async function payPlan(request, env) {
  let tier = "free";
  const session = await currentSession(request, env);
  if (session?.email && env.DB) {
    const { results } = await env.DB.prepare("SELECT tier FROM orders WHERE id = ? LIMIT 1")
      .bind(session.email)
      .all()
      .catch(() => ({ results: [] }));
    if (results?.[0]?.tier) tier = results[0].tier;
  }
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
  // Fail closed: without the configured secret no request is accepted, and
  // the comparison runs in constant time.
  if (!secret) return false;
  const header = request.headers.get("stripe-signature");
  if (!header) return false;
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

// The hostname the relay compares against: the configured site host without
// its scheme, never a value taken from the probe.
// The site's own hostname, compared against the probe's `host` (no scheme):
// the owner's configured domain wins, and the configured project's URL is
// always the fallback so a missing var can never make this route answer.
function relayHostname(env) {
  const configured = String(env?.SHIPSITE_SITE_DOMAIN ?? "").trim();
  if (configured) {
    const cleaned = configured.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
    if (cleaned && cleaned !== "localhost") return cleaned;
  }
  try {
    return new URL(projectSiteUrl(env)).host.toLowerCase();
  } catch {
    return "";
  }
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
  // Only a signed probe is allowed to carry type, project and host without a
  // transaction id — and it must be handled before any event validation.
  if (payload?.type !== "shipsite.relay.probe") return json({ error: "unknown_event" }, 403);
  // The two fields are compared to the configured project and this site's own
  // hostname (no scheme) — never to values inferred from the probe.
  if (String(payload?.project ?? "") !== projectIdOf(env)) return json({ error: "project_mismatch" }, 403);
  if (String(payload?.host ?? "") !== relayHostname(env)) return json({ error: "host_mismatch" }, 403);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Shipsite-Relay-Host": relayHostname(env),
  };
  return new Response(null, { status: 204, headers });
}

async function payRelay(request, env) {
  const rawBody = await request.text();
  // Freshness and signature are verified before anything reads the payload.
  if (!(await verifyRelaySignature(request, rawBody, env.OWNER_RELAY_SECRET))) {
    return json({ error: "invalid_signature" }, 403);
  }
  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_body" }, 403);
  }
  // The signed probe is the one event allowed to carry type, project and host
  // without a transaction id, and it is handled before event validation.
  if (payload?.type === "shipsite.relay.probe") return relayProbe(request, env, rawBody);
  if (payload?.id == null) return json({ error: "event_id_missing" }, 403);
  const result = await payFulfillment(payload, env, { provider: "stripe", via: "relay" });
  return json({ received: true, ...result }, result.status);
}

export { payRelay, payStatus };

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
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(name)) continue;
    const path = String(raw?.path ?? "/").slice(0, 300);
    const props = {};
    for (const [field, value] of Object.entries(raw?.props ?? {})) {
      if (field === "__proto__") continue;
      if (typeof value === "string" || typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value))) props[field] = value;
    }
    if (!linking) {
      delete props.site_version_id;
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
    if (plan?.limits?.csv_export !== true) return json({ ok: false, error: "not_entitled" }, 403);
    const reservation = await reserveCsvExport(env.DB, session.email, plan.tier, body.requestId);
    if (reservation.ok !== true) return json(reservation, reservation.status);
    return json(reservation, 200);
  } catch {
    return json({ ok: false, error: "db_unavailable" }, 503);
  }
}
// ---------- router ----------

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  try {
    switch (`${request.method} ${path}`) {
      case "GET /api/auth/config":
        return await authConfig(request, env);
      case "GET /api/auth/google/start":
        return await authStart(request, env, url);
      case "GET /api/auth/google/callback":
        return await authCallback(request, env, url);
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
