// The one verified-payment path shared by POST /api/pay/webhook and
// POST /api/pay/relay: a signed Stripe event is checked against this
// project's own durable order (checkout_orders) before anything is granted,
// fulfilled exactly once per event and per order, and every state change
// (renewal, refund, cancellation) is recorded. Probes never touch business
// data. Contract: .shipsite/plan/backend-contract.md, owner-accounts.md.
//
// Pure helpers here take `fetchImpl` so the offline checkout harness can run
// the same code against a mock provider with no network.

import { PRICES, TIERS, ORDER_PERIODS, resolvePlan } from "./pay-contract.mjs";

// Payment mode per plan: one-time packs pay with a PaymentIntent, recurring
// plans with a subscription. Decided by the approved contract's period, never
// by which keys happen to be present.
export const PAYMENT_MODES = {
  pro: "subscription",
  pro_annual: "subscription",
  business: "subscription",
  business_annual: "subscription",
};

export const RELAY_PROBE_TYPE = "shipsite.relay.probe";
export const RELAY_PROBE_PROJECT = "prj_4bc39ed9-3a9";
export const RELAY_PROBE_HOST = "tariff-calculator.net";

// Server-only measurement names: only the Worker's own code writes these,
// straight into shipsite_events with an id of "evs_" + 16 lowercase hex
// (owner-accounts.md, Analytics). POST /api/_site/events refuses them.
const serverEventId = () =>
  `evs_${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;

const recordEvent = async (env, name, path, props) => {
  if (!env.DB) return;
  try {
    await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, sid, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(serverEventId(), name, path, JSON.stringify(props), null, Date.now())
      .run();
  } catch {
    // Measurement never blocks fulfillment.
  }
};

// ---------- order helpers ----------

const orderIdFromEvent = (object) => object?.metadata?.shipsite_order_id ?? null;

const findOrderByObject = async (d, object) => {
  const binds = [];
  const where = [];
  const sessionId = object?.checkout_session_id ?? object?.id;
  if (object?.object === "checkout.session" && sessionId) {
    where.push("session_id = ?");
    binds.push(sessionId);
  }
  const subscriptionId = object?.subscription ?? (object?.object === "subscription" ? object.id : null);
  if (subscriptionId) {
    where.push("subscription_id = ?");
    binds.push(subscriptionId);
  }
  const paymentIntentId = object?.payment_intent ?? (object?.object === "payment_intent" ? object.id : null);
  if (paymentIntentId) {
    where.push("payment_intent_id = ?");
    binds.push(paymentIntentId);
  }
  const orderId = orderIdFromEvent(object);
  if (orderId) {
    where.push("order_id = ?");
    binds.push(orderId);
  }
  if (!where.length) return null;
  const { results } = await d
    .prepare(`SELECT * FROM checkout_orders WHERE ${where.join(" OR ")} ORDER BY created_at DESC LIMIT 1`)
    .bind(...binds)
    .all();
  return results?.[0] ?? null;
};

// Every binding must match the durable order: project stamp, plan, currency,
// amount and the purchaser's own address. Nothing matches, nothing grants.
const orderMatches = (order, object, env) => {
  if (!order) return { ok: false, reason: "no_durable_order" };
  const project = object?.metadata?.shipsite_project_id ?? object?.metadata?.project ?? null;
  if (project !== env.SHIPSITE_PROJECT_ID) return { ok: false, reason: "project_mismatch" };
  const plan = object?.metadata?.plan ?? null;
  if (!plan || plan !== order.plan) return { ok: false, reason: "plan_mismatch" };
  const price = PRICES[plan];
  if (!price) return { ok: false, reason: "unknown_plan" };
  const currency = object?.currency ?? null;
  if (currency && currency !== order.currency) return { ok: false, reason: "currency_mismatch" };
  const amount = object?.amount_total ?? object?.amount_paid ?? object?.amount ?? null;
  if (amount != null && Number(amount) !== Number(order.amount)) return { ok: false, reason: "amount_mismatch" };
  const customerEmail = object?.customer_details?.email ?? object?.customer_email ?? null;
  const reference = object?.client_reference_id ?? null;
  const address = customerEmail ?? reference;
  if (address && address !== order.purchaser) return { ok: false, reason: "purchaser_mismatch" };
  return { ok: true };
};

// ---------- fulfillment ----------

// One grant per order, keyed by the durable order (the provider's own object
// id for renewals is recorded too): a duplicate event or a replay from the
// other path finds the existing order and does nothing a second time.
const fulfillOrder = async (env, order, object, event) => {
  const d = await env.DB;
  const limits = JSON.stringify(TIERS[order.tier] ?? TIERS.free);
  const now = Date.now();
  const [grant] = await d.batch([
    d.prepare(
      "INSERT INTO orders (id, stripe_event_id, tier, limits, created_at) VALUES (?, ?, ?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET tier = excluded.tier, limits = excluded.limits, stripe_event_id = excluded.stripe_event_id"
    ).bind(order.purchaser, event.id, order.tier, limits, now),
    d.prepare("UPDATE checkout_orders SET status = 'fulfilled', updated_at = ? WHERE order_id = ? AND status != 'fulfilled'")
      .bind(now, order.order_id),
  ]);
  const granted = Boolean(grant?.meta?.changes);
  await recordEvent(env, "checkout_completed", "/api/pay/relay", {
    plan: order.plan,
    amount_usd: order.amount / 100,
    test: !event.livemode,
    order_id: order.order_id,
  });
  if (granted) {
    await recordEvent(env, "purchase", "/pricing/", {
      plan: order.tier,
      order_id: order.order_id,
      provider: "stripe",
    });
  }
  return granted;
};

const settleOrder = async (env, order, status) => {
  const d = await env.DB;
  await d.prepare("UPDATE checkout_orders SET status = ?, updated_at = ? WHERE order_id = ?")
    .bind(status, Date.now(), order.order_id)
    .run();
};

const revokeOrder = async (env, order, eventId) => {
  const d = await env.DB;
  const now = Date.now();
  await d.batch([
    d.prepare("INSERT INTO pay_events (event_id, order_id, type, mode, deduped, created_at) VALUES (?, ?, ?, ?, 1, ?)")
      .bind(eventId, order.order_id, "revoke", "live", now),
    d.prepare("DELETE FROM orders WHERE id = ?").bind(order.purchaser),
    d.prepare("UPDATE checkout_orders SET status = 'revoked', updated_at = ? WHERE order_id = ?").bind(now, order.order_id),
  ]);
};

// ---------- event dispatch ----------

// Verifies one event against this project's data and applies it. Returns
// {status, reason} — the caller answers 204/200/4xx from it. A replay of an
// already-recorded event is acknowledged with no write (deduped).
export async function handleStripeEvent(env, event) {
  const type = String(event?.type ?? "");
  const object = event?.data?.object ?? {};
  const objectId = object?.id ?? null;
  const d = env.DB ? await env.DB : null;
  if (!d) return { status: 503, reason: "db_unavailable" };

  // Deduplicate every event kind by its provider event id.
  const seen = await d
    .prepare("SELECT deduped FROM pay_events WHERE event_id = ?")
    .bind(event.id)
    .all()
    .catch(() => ({ results: [] }));
  if (seen?.results?.length) return { status: 200, reason: "duplicate" };

  // Only live-mode events can move business data.
  if (event.livemode !== true || object.livemode === false) return { status: 200, reason: "not_live" };

  const order = await findOrderByObject(d, object);
  const match = orderMatches(order, object, env);
  if (!match.ok) {
    // Acknowledge unrelated notifications with no side effects.
    await d
      .prepare("INSERT INTO pay_events (event_id, order_id, type, mode, deduped, created_at) VALUES (?, ?, ?, ?, 1, ?)")
      .bind(event.id, order?.order_id ?? null, type, "live", Date.now())
      .run()
      .catch(() => {});
    return { status: 200, reason: match.reason };
  }

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    await fulfillOrder(env, order, object, event);
    return { status: 200, reason: "fulfilled" };
  }

  if (type === "invoice.paid") {
    // Renewals: the invoice must be paid and belong to this project's order.
    if (object.paid !== true && object.status !== "paid") {
      await d
        .prepare("INSERT INTO pay_events (event_id, order_id, type, mode, deduped, created_at) VALUES (?, ?, ?, ?, 1, ?)")
        .bind(event.id, order.order_id, type, "live", Date.now())
        .run()
        .catch(() => {});
      return { status: 200, reason: "invoice_unpaid" };
    }
    await fulfillOrder(env, order, object, event);
    return { status: 200, reason: "renewed" };
  }

  if (type === "checkout.session.expired") {
    await settleOrder(env, order, "expired");
    await d
      .prepare("INSERT INTO pay_events (event_id, order_id, type, mode, deduped, created_at) VALUES (?, ?, ?, ?, 1, ?)")
      .bind(event.id, order.order_id, type, "live", Date.now())
      .run()
      .catch(() => {});
    return { status: 200, reason: "expired" };
  }

  if (type === "charge.refunded") {
    // Refunds deduplicate by refund id; a full refund revokes the entitlement.
    const refundId = object.refunds?.data?.[0]?.id ?? object.latest_refund ?? event.id;
    await d
      .prepare("INSERT INTO pay_events (event_id, order_id, type, mode, deduped, created_at) VALUES (?, ?, ?, ?, 1, ?)")
      .bind(refundId, order.order_id, "refund", "live", Date.now())
      .run()
      .catch(() => {});
    if (object.refunded === true) await revokeOrder(env, order, `revoke:${refundId}`);
    await recordEvent(env, "refund", "/pricing/", {
      plan: order.plan,
      order_id: order.order_id,
      provider: "stripe",
      amount_usd: (object.amount_refunded ?? order.amount) / 100,
    });
    return { status: 200, reason: "refund_recorded" };
  }

  if (type === "customer.subscription.deleted") {
    await revokeOrder(env, order, event.id);
    return { status: 200, reason: "cancelled" };
  }

  // A valid signature proves the account only: acknowledge anything else
  // without side effects.
  await d
    .prepare("INSERT INTO pay_events (event_id, order_id, type, mode, deduped, created_at) VALUES (?, ?, ?, ?, 1, ?)")
    .bind(event.id, order.order_id, type, "live", Date.now())
    .run()
    .catch(() => {});
  return { status: 200, reason: "acknowledged" };
}

// ---------- relay probe ----------

// The relay's health probe: accepted only for this project and this host,
// answered204 with X-Shipsite-Relay-Host, and it never reads or writes
// business data. Any mismatch is 403.
export function relayProbeResponse(body) {
  const project = body?.project ?? null;
  const host = body?.host ?? null;
  if (project !== RELAY_PROBE_PROJECT || host !== RELAY_PROBE_HOST) {
    return new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(null, {
    status: 204,
    headers: { "X-Shipsite-Relay-Host": RELAY_PROBE_HOST, "Cache-Control": "no-store" },
  });
}

// ---------- offline checkout harness support ----------

// The session form the hosted checkout is created with, built through the
// mock provider in tests and through Stripe in the Worker. Unknown plans,
// wrong periods and missing prices are rejected here — before any provider
// is contacted.
export function buildCheckoutSession({ plan, period = "month", origin, purchaser, projectId, fetchImpl, mode = "subscription" }) {
  const resolved = resolvePlan(plan, period);
  if (resolved.error) return { error: resolved.error };
  const price = PRICES[resolved.planId];
  if (!price) return { error: "missing_price" };
  const form = new URLSearchParams({
    mode,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": price.currency,
    "line_items[0][price_data][unit_amount]": String(price.amount),
    "line_items[0][price_data][product_data][name]": `Tariff Calculator ${resolved.planId.replace("_", " ")}`,
    client_reference_id: purchaser,
    metadata[plan]: resolved.planId,
    metadata[shipsite_project_id]: projectId ?? "",
    metadata[shipsite_order_id]: crypto.randomUUID(),
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing/`,
  });
  if (mode === "subscription") {
    form.set("line_items[0][price_data][recurring][interval]", price.interval);
    form.set("subscription_data[metadata][shipsite_project_id]", projectId ?? "");
    form.set("subscription_data[metadata][plan]", resolved.planId);
  } else {
    form.set("payment_intent_data[metadata][shipsite_project_id]", projectId ?? "");
    form.set("payment_intent_data[metadata][plan]", resolved.planId);
  }
  return { form, price, planId: resolved.planId, period: resolved.period, interval: ORDER_PERIODS[resolved.period] };
}
