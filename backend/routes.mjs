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
const PRICES = {
  pro: { amount: 2900, interval: "month", tier: "pro" },
  pro_yearly: { amount: 29000, interval: "year", tier: "pro" },
  business: { amount: 6900, interval: "month", tier: "business" },
  business_yearly: { amount: 69000, interval: "year", tier: "business" },
};

import { reserveCsvExport } from "./csv-usage.mjs";
import { processProviderEvent, verifySignedRequest, priceCatalog, normalizeCheckoutPlan, modeFor } from "./pay-paths.mjs";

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
const newOrderId = () => `ord_${Date.now().toString(36)}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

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
  const stripeKey = paymentKeyFor(env);
  if (!stripeKey) return json({ error: "payments_not_connected" }, 503);
  const catalog = priceCatalog();
  const planKey = url.searchParams.get("plan") || "";
  const period = url.searchParams.get("period") === "yearly" ? "yearly" : "monthly";
  const normalized = normalizeCheckoutPlan({ tierId: planKey, period, catalog });
  if (!normalized.ok) return json({ error: "invalid_plan", reason: normalized.reason }, 400);
  const price = normalized.price;
  const orderId = newOrderId();
  const project = env.SHIPSITE_PROJECT_ID ?? "";
  const mode = modeFor(normalized.tier, normalized.period, catalog) || "subscription";
  const session = await currentSession(request, env);
  const email = session?.email ?? (url.searchParams.get("email") || "").trim().toLowerCase();
  const buyer = session?.email ?? email;
  // Persist the durable order before the buyer is redirected. Never a redirect
  // that can grant: the webhook or the relay fulfills it.
  await env.DB.prepare(
    `INSERT INTO orders (order_id, buyer, email, project_id, tier, period, mode, currency, amount_minor, provider, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'stripe', 'pending', ?)`
  )
    .bind(orderId, buyer, email, project, normalized.tier, normalized.period, mode, price.currency, price.cents, new Date().toISOString())
    .run();
  const recurring = mode === "subscription" ? (normalized.period === "yearly" ? "year" : "month") : undefined;
  const body = new URLSearchParams({
    mode,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": price.currency,
    "line_items[0][price_data][unit_amount]": String(price.cents),
    ...(recurring ? { "line_items[0][price_data][recurring][interval]": recurring } : {}),
    "line_items[0][price_data][product_data][name]": `Tariff Calculator ${normalized.tier} ${normalized.period}`,
    "metadata[shipsite_project_id]": project,
    "metadata[shipsite_tier_id]": normalized.tier,
    "metadata[shipsite_period]": normalized.period,
    "metadata[shipsite_order_id]": orderId,
    ...(email ? { customer_email: email } : {}),
    success_url: `${url.origin}/pricing/?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${url.origin}/pricing/`,
  });
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${stripeKey}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) return json({ error: "checkout_failed" }, 502);
  const created = await response.json();
  await env.DB.prepare("UPDATE orders SET provider_order_id = ? WHERE order_id = ?").bind(created.id, orderId).run();
  const headers = new Headers({ "Cache-Control": "no-store" });
  setCookie(headers, BUYER_COOKIE, created.id, 86400 * 7);
  return json({ url: created.url, session_id: created.id, order_id: orderId }, 200, headers);
}

async function payReturn(request, env, url) {
  // The return redirect never grants. It only reports what the webhook or relay
  // already did; a success URL alone proves nothing.
  const sessionId = url.searchParams.get("session_id") || "";
  if (!sessionId || !paymentsReady(env)) return json({ status: "unknown", plan: null, order_id: null });
  const stripeKey = paymentKeyFor(env);
  if (!stripeKey) return json({ status: "unknown", plan: null, order_id: null });
  try {
    const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${stripeKey}` },
    });
    if (!response.ok) return json({ status: "unknown", plan: null, order_id: sessionId });
    const checkout = await response.json();
    const orderId = checkout.metadata?.shipsite_order_id ?? sessionId;
    const row = await env.DB.prepare("SELECT status, tier FROM orders WHERE provider_order_id = ? OR order_id = ?")
      .bind(sessionId, orderId)
      .first()
      .catch(() => null);
    const status = row?.status ?? (checkout.payment_status === "paid" ? "pending_fulfillment" : "pending");
    return json({ status, plan: row?.tier ?? null, order_id: orderId, session_id: sessionId });
  } catch {
    return json({ status: "unknown", plan: null, order_id: sessionId });
  }
}

async function payWebhook(request, env) {
  if (!paymentsReady(env)) return json({ error: "payments_not_connected" }, 503);
  const stripeKey = paymentKeyFor(env);
  if (!stripeKey) return json({ error: "payments_not_connected" }, 503);
  const secret = env.PAYMENT_WEBHOOK_SECRET || env.OWNER_RELAY_SECRET || "";
  const rawBody = await request.text();
  const verified = await verifySignedRequest({ secret, signatureHeader: request.headers.get("stripe-signature"), rawBody });
  if (!verified) return json({ error: "invalid_signature" }, 400);
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "bad_payload" }, 400);
  }
  const mode = stripeKey && (stripeKey.startsWith("sk_live_") || stripeKey.startsWith("rk_live_")) ? "live" : "test";
  const handled = await processProviderEvent({ db: env.DB, event, requestHost: new URL(request.url).hostname, mode });
  if (handled.probe) return handled.response;
  return json(handled.body, handled.status);
}

async function payRelay(request, env) {
  // Only OWNER_RELAY_SECRET signs here; fail closed without it.
  const secret = env.OWNER_RELAY_SECRET || "";
  if (!secret) return json({ error: "relay_secret_missing" }, 503);
  const rawBody = await request.text();
  const verified = await verifySignedRequest({ secret, signatureHeader: request.headers.get("stripe-signature"), rawBody });
  if (!verified) return json({ error: "invalid_signature" }, 400);
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "bad_payload" }, 400);
  }
  const handled = await processProviderEvent({ db: env.DB, event, requestHost: new URL(request.url).hostname, mode: "live" });
  if (handled.probe) return handled.response;
  return json(handled.body, handled.status);
}

async function payPlan(request, env, url = new URL(request.url)) {
  const sessionId = url.searchParams.get("session_id") || "";
  const session = await currentSession(request, env);
  const buyer = (session?.email ?? url.searchParams.get("buyer") ?? "").toLowerCase();
  if (sessionId && env.DB) {
    const row = await env.DB.prepare(
      `SELECT e.tier, e.status, e.period FROM pay_entitlements e
       WHERE e.order_id IN (SELECT order_id FROM orders WHERE provider_order_id = ? OR order_id = ?)
       ORDER BY e.granted_at DESC LIMIT 1`
    )
      .bind(sessionId, sessionId)
      .first()
      .catch(() => null);
    if (row) return json({ tier: row.tier, status: row.status, period: row.period, limits: TIERS[row.tier] ?? TIERS.free });
  }
  if (buyer && env.DB) {
    const row = await env.DB.prepare(
      "SELECT tier, status, period FROM pay_entitlements WHERE buyer = ? AND status = 'active' ORDER BY granted_at DESC LIMIT 1"
    )
      .bind(buyer)
      .first()
      .catch(() => null);
    if (row) return json({ tier: row.tier, status: row.status, period: row.period, limits: TIERS[row.tier] ?? TIERS.free });
  }
  return json({ tier: "free", status: "active", limits: TIERS.free });
}

async function payStatus(request, env) {
  const key = paymentKeyFor(env);
  const mode = key && (key.startsWith("sk_live_") || key.startsWith("rk_live_")) ? "live" : key ? "test" : "setup";
  const catalog = priceCatalog();
  const products = {};
  for (const [tierId, entry] of Object.entries(catalog)) {
    for (const periodKey of Object.keys(entry)) {
      if (periodKey === "recurring") continue;
      const id = periodKey === "yearly" ? `${tierId}_yearly` : tierId;
      products[id] = env[`${id.toUpperCase()}_PRICE_ID`] ?? null;
    }
  }
  return json({
    keysBound: Boolean(key),
    mode,
    ready: paymentsReady(env),
    publicSalesAllowed: false,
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
        return await payPlan(request, env, url);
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
