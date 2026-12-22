// Payment state machine shared by the webhook path and the relay path.
// Everything here is state on this Worker: no network, no provider calls.
// A callback (redirect, webhook, relay) is never trusted by itself; a grant
// requires a durable order written at checkout and a settled provider state
// matched against it (amount, currency, plan, period, buyer, project).
import { createHash } from "node:crypto";

const sha256Hex = (input) => createHash("sha256").update(input, "utf8").digest("hex");

export const RELAY_PROJECT = "prj_4bc39ed9-3a9";
export const RELAY_HOST = "tariff-calculator.net";
export const RELAY_KIND = "shipsite.relay.probe";

export function utf8(str) {
  return new TextEncoder().encode(str);
}

/** Stripe-Signature style HMAC-SHA256 hex digest over "<t>.<rawBody>". */
export function stripeSignatureHex(secret, timestamp, rawBody) {
  return hmacHex(utf8(secret), utf8(`${timestamp}.${rawBody}`));
}

export async function hmacHex(keyBytes, messageBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signature = await crypto.subtle.sign("HMAC", key, messageBytes);
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqualHex(a, b) {
  const x = typeof a === "string" ? a.toLowerCase() : a;
  const y = typeof b === "string" ? b.toLowerCase() : b;
  if (typeof x !== "string" || typeof y !== "string" || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

export function readStripeSignature(header, nowMs) {
  if (typeof header !== "string") return null;
  const parts = new Map();
  for (const piece of header.split(",")) {
    const index = piece.indexOf("=");
    if (index < 1) continue;
    parts.set(piece.slice(0, index).trim(), piece.slice(index + 1).trim());
  }
  const t = Number(parts.get("t"));
  if (!Number.isFinite(t) || t <= 0) return null;
  const signature = parts.get("v1");
  if (!signature) return null;
  const ageMs = Math.abs(nowMs - t * 1000);
  if (ageMs > 5 * 60 * 1000) return null; // stale timestamp: reject, never accept
  return { timestamp: t, signature };
}

/**
 * Verify a callback against OWNER_RELAY_SECRET (the webhook signing secret).
 * Fails closed: no secret, no match, stale timestamp -> null.
 */
export async function verifySignedRequest({ secret, signatureHeader, rawBody, nowMs = Date.now() }) {
  if (!secret || typeof secret !== "string") return null;
  const parsed = readStripeSignature(signatureHeader, nowMs);
  if (!parsed) return null;
  const expected = await stripeSignatureHex(secret, parsed.timestamp, rawBody);
  return safeEqualHex(expected, parsed.signature) ? parsed : null;
}

function cents(amount) {
  const n = Number(amount);
  return Number.isFinite(n) ? n : NaN;
}

export function parseAmountMinor(raw) {
  if (typeof raw === "number") return Math.round(raw);
  if (typeof raw === "string" && raw.trim() !== "") return Math.round(Number(raw));
  return NaN;
}

/**
 * The exact mapping this site charges: tier + period -> price in USD cents.
 * Intro pricing is part of the price object, never an ad-hoc discount.
 * An entry that cannot produce a price is rejected, never guessed.
 */
export function priceFor(tierId, period, catalog) {
  const entry = catalog[tierId];
  if (!entry) return { reason: "unknown_plan" };
  if (period !== "monthly" && period !== "yearly") return { reason: "wrong_interval" };
  const price = entry[period];
  if (!price || price.cents === undefined || price.cents === null) return { reason: "missing_price" };
  const centsValue = parseAmountMinor(price.cents);
  if (!Number.isFinite(centsValue) || centsValue <= 0) return { reason: "missing_price" };
  const currency = String(price.currency || "USD").toUpperCase();
  return { price: { cents: centsValue, currency, introCents: price.introCents ?? null, introCycles: price.introCycles ?? null, trialDays: price.trialDays ?? 0 } };
}

/**
 * Validate a checkout request against the catalog. Returns a rejection reason
 * or the normalized plan. Used by the live checkout route and by the offline
 * harness, so both enforce one mapping.
 */
export function normalizeCheckoutPlan({ tierId, period, catalog }) {
  if (!tierId || !period) return { ok: false, reason: "missing_plan" };
  const result = priceFor(tierId, period, catalog);
  if (result.reason) return { ok: false, reason: result.reason };
  return { ok: true, tier: String(tierId), period, price: result.price };
}

export function priceCatalog() {
  return {
    pro: {
      monthly: { cents: 2900, currency: "USD", introCents: 1450, introCycles: 3, trialDays: 0 },
      yearly: { cents: 29000, currency: "USD", trialDays: 0 },
    },
    business: {
      monthly: { cents: 6900, currency: "USD", trialDays: 0 },
      yearly: { cents: 69000, currency: "USD", trialDays: 0 },
    },
    pack10: {
      recurring: false,
      monthly: { cents: 900, currency: "USD" },
    },
  };
}

/** One-time packs are charged in payment mode; recurring plans use subscription mode. */
export function modeFor(tierId, period, catalog) {
  const entry = catalog[tierId];
  if (!entry) return null;
  return entry.recurring === false ? "payment" : "subscription";
}

export function isProbeEvent(event) {
  return !!event && event.type === RELAY_KIND;
}

export function probeProjectOf(event) {
  return event && event.data && event.data.object && event.data.object.project_id ? String(event.data.object.project_id) : "";
}

/**
 * Handle a relay probe. Probes never mutate business data: they only answer.
 * 204 with X-Shipsite-Relay-Host when project and host match; 403 otherwise.
 */
export async function handleRelayProbe(event, requestHost) {
  const project = probeProjectOf(event);
  const host = String(requestHost || "").toLowerCase();
  if (project !== RELAY_PROJECT || host !== RELAY_HOST) {
    return new Response(null, { status: 403, headers: { "X-Content-Type-Options": "nosniff" } });
  }
  return new Response(null, { status: 204, headers: { "X-Shipsite-Relay-Host": RELAY_HOST } });
}

function orderIdOf(providerOrder) {
  if (typeof providerOrder !== "string" || !providerOrder) return "";
  return providerOrder;
}

async function readOrder(db, orderId) {
  const row = await db
    .prepare("SELECT order_id AS id, tier, period, amount_minor, currency, buyer, email, status, provider, project_id, order_id, provider_order_id, customer_id FROM orders WHERE order_id = ?")
    .bind(orderId)
    .first();
  return row || null;
}

async function readOrderForProvider(db, providerOrder) {
  const row = await db
    .prepare("SELECT order_id AS id, tier, period, amount_minor, currency, buyer, email, status, provider, project_id, order_id, provider_order_id, customer_id FROM orders WHERE provider_order_id = ? OR order_id = ?")
    .bind(providerOrder, providerOrder)
    .first();
  return row || null;
}

async function readEntitlement(db, orderId) {
  const row = await db
    .prepare("SELECT order_id, tier, status, granted_at, refunded_at, period FROM pay_entitlements WHERE order_id = ?")
    .bind(orderId)
    .first();
  return row || null;
}

/**
 * Fulfill once, across every path that reaches it (direct webhook or relay).
 * Keyed by provider order and event kind; a second call is a no-op.
 * Fulfillment is idempotent: an already-active entitlement is never re-granted,
 * so replayed, duplicated or retried purchases cannot double-charge entitlements.
 */
export async function fulfillOnce({ db, order, event, mode, now }) {
  const orderId = order.order_id || order.id;
  const existing = await readEntitlement(db, orderId);
  if (existing && existing.status === "active" && existing.granted_at) {
    return { granted: false, already: true, entitlement: existing };
  }
  const at = new Date(now).toISOString();
  const buyer = order.email || order.buyer || "";
  await db
    .prepare(
      `INSERT INTO pay_entitlements (order_id, buyer, tier, period, status, granted_at, refunded_at, provider, project_id)
       VALUES (?, ?, ?, ?, 'active', ?, NULL, ?, ?)
       ON CONFLICT(order_id) DO UPDATE SET status = 'active', granted_at = COALESCE(pay_entitlements.granted_at, excluded.granted_at), buyer = excluded.buyer, tier = excluded.tier, period = excluded.period`
    )
    .bind(orderId, buyer, order.tier, order.period || null, at, order.provider || "stripe", order.project_id || null)
    .run();
  await db
    .prepare("UPDATE orders SET status = 'paid', paid_at = COALESCE(paid_at, ?), granted_at = COALESCE(granted_at, ?) WHERE order_id = ?")
    .bind(at, at, orderId)
    .run();
  return { granted: true, entitlement: await readEntitlement(db, orderId) };
}

export async function recordEvent({ db, event, providerOrder, mode, project, handled }) {
  const digest = sha256Hex(`${mode}:${providerOrder}:${event.id}`);
  await db
    .prepare(
      `INSERT INTO pay_event_processed (id, event_id, provider, mode, project_id, provider_order_id, kind, handled, created_at)
       VALUES (?, ?, 'stripe', ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    )
    .bind(digest, event.id || "", mode, project, providerOrder || "", event.type || "", JSON.stringify(handled), new Date().toISOString())
    .run();
}

export async function isDuplicateEvent({ db, event, providerOrder, mode }) {
  const digest = sha256Hex(`${mode}:${providerOrder}:${event.id}`);
  const row = await db.prepare("SELECT id FROM pay_event_processed WHERE id = ?").bind(digest).first();
  return !!row;
}

function eventProject(event) {
  const object = event && event.data && event.data.object;
  if (!object) return "";
  const meta = object.metadata || {};
  return String(meta.shipsite_project_id || object.shipsite_project_id || "");
}

function eventOrderRef(event) {
  const object = event && event.data && event.data.object;
  if (!object) return "";
  const meta = object.metadata || {};
  return String(meta.shipsite_order_id || object.shipsite_order_id || "");
}

function amountOf(event) {
  const object = event && event.data && event.data.object;
  if (!object) return NaN;
  if (object.amount_total !== undefined && object.amount_total !== null) return parseAmountMinor(object.amount_total);
  if (object.amount !== undefined && object.amount !== null) return parseAmountMinor(object.amount);
  return NaN;
}

function currencyOf(event) {
  const object = event && event.data && event.data.object;
  return object && object.currency ? String(object.currency).toUpperCase() : "";
}

function paidOf(event) {
  const object = event && event.data && event.data.object;
  return !!(object && (object.paid === true || object.status === "paid" || object.payment_status === "paid" || object.status === "succeeded"));
}

function buyerOf(event) {
  const object = event && event.data && event.data.object;
  if (!object) return "";
  return String(object.customer_email || object.customer_details?.email || object.receipt_email || object.email || object.metadata?.email || "");
}

function planOf(event) {
  const object = event && event.data && event.data.object;
  if (!object) return "";
  const meta = object.metadata || {};
  return String(meta.shipsite_tier_id || meta.shipsite_tier || "");
}

function periodOf(event) {
  const object = event && event.data && event.data.object;
  if (!object) return "";
  const meta = object.metadata || {};
  return String(meta.shipsite_period || "");
}

function orderRefFrom(object) {
  if (!object) return "";
  const meta = object.metadata || {};
  return String(meta.shipsite_order_id || meta.shipsite_order || "");
}

/**
 * The single event pipeline. Every callback (webhook or relay) runs it after
 * signature verification. It rejects live-only mismatches, deduplicates,
 * fulfills once, restores entitlements on paid renewals, processes refunds,
 * and answers replays with the stored result.
 */
export async function processProviderEvent({ db, event, requestHost, mode = "test", now = Date.now() }) {
  if (!event || typeof event.type !== "string") return { status: 400, body: { error: "bad_event" } };

  if (isProbeEvent(event)) {
    return { probe: true, response: await handleRelayProbe(event, requestHost) };
  }

  const project = eventProject(event);
  const providerOrder = orderRefFrom(event.data && event.data.object) || eventOrderRef(event);

  // Live mode only: a live event must belong to this project.
  if (mode === "live" && project && project !== RELAY_PROJECT) {
    return { status: 403, body: { error: "project_mismatch" } };
  }

  const duplicate = await isDuplicateEvent({ db, event, providerOrder, mode });
  if (duplicate) return { status: 200, body: { received: true, replay: true } };

  const type = event.type;
  const object = event.data && event.data.object;

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    const order = await readOrderForProvider(db, providerOrder);
    if (!order) {
      await recordEvent({ db, event, providerOrder, mode, project, handled: { acknowledged: true, reason: "unknown_order" } });
      return { status: 404, body: { error: "unknown_order" } };
    }
    if (mode === "live" && order.project_id && order.project_id !== RELAY_PROJECT) {
      return { status: 403, body: { error: "project_mismatch" } };
    }
    const mismatches = verifyOrderAgainstEvent({ order, event, mode });
    if (mismatches.length) {
      await recordEvent({ db, event, providerOrder, mode, project, handled: { rejected: mismatches } });
      return { status: 403, body: { error: "order_mismatch", fields: mismatches } };
    }
    if (!paidOf(event)) {
      await recordEvent({ db, event, providerOrder, mode, project, handled: { pending: true } });
      return { status: 200, body: { received: true, pending: true } };
    }
    const result = await fulfillOnce({ db, order, event, mode, now });
    await recordEvent({ db, event, providerOrder, mode, project, handled: { fulfilled: result.granted, already: !!result.already } });
    return { status: 200, body: { received: true, fulfilled: result.granted } };
  }

  if (type === "invoice.paid" || type === "invoice.payment_succeeded") {
    // Paid renewals restore entitlement; they never create a new order.
    const invoice = object || {};
    const customerRef = String(invoice.customer || "");
    const subscriptionRef = String(invoice.subscription || invoice.subscriptions?.data?.[0]?.id || "");
    const rows = await db
      .prepare("SELECT o.order_id AS id, o.tier, o.period, o.email, o.provider, o.project_id FROM orders o WHERE o.status = 'paid' AND (o.customer_id = ? OR o.provider_order_id = ? OR o.provider_order_id = ?) ORDER BY o.created_at DESC LIMIT 1")
      .bind(customerRef, subscriptionRef, orderRefFrom(invoice))
      .all();
    const order = rows && rows.results && rows.results.length ? rows.results[0] : null;
    if (!order) {
      // Unrelated notification: acknowledge without side effects.
      await recordEvent({ db, event, providerOrder: subscriptionRef || customerRef, mode, project, handled: { acknowledged: true, reason: "unrelated" } });
      return { status: 200, body: { received: true } };
    }
    const mismatches = verifyOrderAgainstEvent({ order, event, mode, allowMissingAmount: true });
    if (mismatches.length) {
      await recordEvent({ db, event, providerOrder: subscriptionRef || customerRef, mode, project, handled: { rejected: mismatches } });
      return { status: 403, body: { error: "order_mismatch", fields: mismatches } };
    }
    await db
      .prepare("UPDATE pay_entitlements SET status = 'active', refunded_at = NULL, granted_at = COALESCE(granted_at, ?) WHERE order_id = ?")
      .bind(new Date(now).toISOString(), order.id)
      .run();
    await db.prepare("UPDATE orders SET status = 'paid' WHERE order_id = ?").bind(order.id).run();
    await recordEvent({ db, event, providerOrder: subscriptionRef || customerRef, mode, project, handled: { renewed: true } });
    return { status: 200, body: { received: true, renewed: true } };
  }

  if (type === "charge.refunded" || type === "refund.updated" || type === "charge.dispute.closed") {
    const refundId = String((object && (object.refund || object.id)) || "");
    const dedupeKey = refundId || providerOrder;
    const alreadyRefunded = await db
      .prepare("SELECT id FROM pay_event_processed WHERE provider_order_id = ? AND kind = 'refund'")
      .bind(dedupeKey)
      .first();
    if (alreadyRefunded) return { status: 200, body: { received: true, replay: true } };
    const order = await readOrderForProvider(db, providerOrder);
    if (!order) {
      await recordEvent({ db, event, providerOrder: dedupeKey, mode, project, handled: { acknowledged: true, reason: "unrelated" } });
      return { status: 200, body: { received: true } };
    }
    const at = new Date(now).toISOString();
    await db
      .prepare("UPDATE pay_entitlements SET status = 'refunded', refunded_at = ? WHERE order_id = ?")
      .bind(at, order.id)
      .run();
    await db.prepare("UPDATE orders SET status = 'refunded' WHERE order_id = ?").bind(order.id).run();
    await db
      .prepare("DELETE FROM pay_entitlements WHERE buyer = ? AND tier = ? AND status = 'active'")
      .bind(order.email || order.buyer || "", order.tier)
      .run();
    await recordEvent({ db, event, providerOrder: dedupeKey, mode, project, handled: { refunded: true } });
    return { status: 200, body: { received: true, refunded: true } };
  }

  if (
    type === "customer.subscription.deleted" ||
    type === "customer.subscription.updated" ||
    type === "checkout.session.expired" ||
    type === "checkout.session.deleted"
  ) {
    const sub = object || {};
    const subRef = String(sub.id || providerOrder);
    const rows = await db
      .prepare("SELECT order_id AS id, tier, email FROM orders WHERE provider_order_id = ? OR order_id = ? ORDER BY created_at DESC LIMIT 1")
      .bind(subRef, subRef)
      .all();
    const order = rows && rows.results && rows.results.length ? rows.results[0] : null;
    if (order && type === "customer.subscription.deleted") {
      await db
        .prepare("UPDATE pay_entitlements SET status = 'cancelled', refunded_at = COALESCE(refunded_at, ?) WHERE order_id = ?")
        .bind(new Date(now).toISOString(), order.id)
        .run();
      await db.prepare("UPDATE orders SET status = 'cancelled' WHERE order_id = ?").bind(order.id).run();
    }
    await recordEvent({ db, event, providerOrder: subRef, mode, project, handled: { cancelled: !!order && type === "customer.subscription.deleted", acknowledged: !order } });
    return { status: 200, body: { received: true } };
  }

  // Unknown event kinds: acknowledge without side effects.
  await recordEvent({ db, event, providerOrder, mode, project, handled: { acknowledged: true } });
  return { status: 200, body: { received: true } };
}

/** Compare a durable order with the provider's settled object. Returns mismatch field names. */
export function verifyOrderAgainstEvent({ order, event, mode, allowMissingAmount = false }) {
  const mismatches = [];
  const object = event.data && event.data.object;
  if (!object) return ["object"];
  if (mode === "live" && order.project_id && order.project_id !== RELAY_PROJECT) mismatches.push("project");
  const meta = object.metadata || {};
  const eventProjectId = String(meta.shipsite_project_id || "");
  if (mode === "live" && eventProjectId && eventProjectId !== RELAY_PROJECT) mismatches.push("project");
  const eventOrder = String(meta.shipsite_order_id || "");
  if (eventOrder && order.id && eventOrder !== order.id) mismatches.push("order");
  const amount = amountOf(event);
  if (Number.isFinite(amount) && order.amount_minor != null && Number(order.amount_minor) !== amount) mismatches.push("amount");
  if (!Number.isFinite(amount) && !allowMissingAmount) mismatches.push("amount");
  const currency = currencyOf(event);
  if (currency && order.currency && currency !== String(order.currency).toUpperCase()) mismatches.push("currency");
  const plan = planOf(event);
  if (plan && order.tier && plan !== order.tier) mismatches.push("plan");
  const period = periodOf(event);
  if (period && order.period && period !== order.period) mismatches.push("period");
  const buyer = buyerOf(event);
  if (buyer && order.email && buyer.toLowerCase() !== String(order.email).toLowerCase()) mismatches.push("buyer");
  return mismatches;
}
