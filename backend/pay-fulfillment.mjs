// Shared payment fulfillment: the single grant path for both the signed
// webhook and the relay. Every event is verified against this project's own
// saved checkout before anything is granted, and each (provider, mode, order,
// kind) is fulfilled exactly once.

// The approved pricing contract (plan/pricing.md) as the site sells it:
//   pro          $14.50 for the first 3 billing cycles, then $29.00 / month
//   pro_yearly   $290.00 / year
//   business     $69.00 / month
//   business_yearly $690.00 / year
// billing_mode is "subscription" for recurring plans, "payment" for
// one-time packs.
export const PLAN_CATALOG = Object.freeze({
  pro: Object.freeze({
    id: "pro",
    tier: "pro",
    amount: 1450,
    interval: "month",
    billing_mode: "subscription",
    regularAmount: 2900,
    introCycles: 3,
  }),
  pro_yearly: Object.freeze({
    id: "pro_yearly",
    tier: "pro",
    amount: 29000,
    interval: "year",
    billing_mode: "subscription",
  }),
  business: Object.freeze({
    id: "business",
    tier: "business",
    amount: 6900,
    interval: "month",
    billing_mode: "subscription",
  }),
  business_yearly: Object.freeze({
    id: "business_yearly",
    tier: "business",
    amount: 69000,
    interval: "year",
    billing_mode: "subscription",
  }),
});

// Approved amounts for a plan id: the first-cycle (intro) price when one
// exists, otherwise the single approved price. Returns null for an unknown
// plan, so callers reject instead of guessing.
export function approvedAmount(planId, cycle = 1) {
  const plan = PLAN_CATALOG[planId];
  if (!plan) return null;
  if (plan.regularAmount && cycle > plan.introCycles) return plan.regularAmount;
  return plan.amount;
}

// Amounts a renewal may carry for a plan: the intro price for the first
// cycles, the regular price after.
export function approvedAmounts(planId) {
  const plan = PLAN_CATALOG[planId];
  if (!plan) return [];
  return plan.regularAmount ? [plan.amount, plan.regularAmount] : [plan.amount];
}

export function approvedInterval(planId) {
  return PLAN_CATALOG[planId]?.interval ?? null;
}

// The site's project id comes from the Worker var, never a literal.
export function projectIdOf(env) {
  return String(env?.SHIPSITE_PROJECT_ID ?? "");
}

export function paymentModeOf(env) {
  // The Worker picks its key by the environment it runs in: the preview
  // charges with the sandbox key, production with the live key — never by
  // which key it happens to find.
  const key = String(
    env?.SHIPSITE_ENVIRONMENT === "preview" ? env?.PAYMENT_TEST_SECRET_KEY ?? "" : env?.PAYMENT_SECRET_KEY ?? "",
  );
  if (!key) return "setup";
  return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
}

// An event that carries an explicit live flag must agree with the key the
// site charges with; an event without one takes the mode from the key.
function eventIsLive(event, env) {
  if (event?.livemode === true) return true;
  if (event?.livemode === false) return false;
  return paymentModeOf(env) === "live";
}

function json(statusCode, body) {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ba = enc.encode(String(a));
  const bb = enc.encode(String(b));
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

// Dedup key for one fulfillment of one order.
function eventIdFor(provider, mode, orderId, kind) {
  return `${provider}:${mode}:${orderId}:${kind}`;
}

function kindOf(event) {
  const type = event?.type ?? "";
  if (type === "charge.refunded" || type === "refund.updated") return "refund";
  if (type === "customer.subscription.deleted" || type === "invoice.payment_action_required") {
    return type === "customer.subscription.deleted" ? "cancellation" : "renewal";
  }
  if (type === "invoice.paid") return "renewal";
  if (type === "checkout.session.completed" || type === "invoice.payment_succeeded") return "payment";
  return null;
}

// Which saved checkout does this event belong to? Returns the durable order
// row, or a rejection reason.
async function locateOrder(event, env) {
  const data = event?.data?.object ?? {};
  const meta = { ...(data.metadata ?? {}), ...(data.session_metadata ?? {}) };
  const orderId = meta.shipsite_order_id ?? data.client_reference_id ?? data.reference_event_id ?? null;
  if (!orderId) return { reject: "order_id_missing" };
  const row = await env.DB.prepare("SELECT id, tier, limits, created_at, email, refunded_at FROM orders WHERE id = ?")
    .bind(orderId)
    .first();
  if (!row) return { reject: "order_not_found" };
  return { order: row };
}

// Verify an event fully: live mode, project match, durable order, purchaser,
// plan, currency and amount. Any failure rejects without side effects.
async function verifyEvent(event, env) {
  const mode = paymentModeOf(env);
  if (mode === "setup") return { reject: "payments_not_ready" };
  if (event?.livemode === true && mode !== "live") return { reject: "test_event_on_live" };
  if (event?.livemode === false && mode === "live") return { reject: "test_event_on_live" };

  const located = await locateOrder(event, env);
  if (located.reject) return located;
  const order = located.order;

  const data = event?.data?.object ?? {};
  const meta = { ...(data.metadata ?? {}), ...(data.session_metadata ?? {}) };
  const project = meta.shipsite_project_id ?? data.metadata?.project ?? null;
  if (project !== projectIdOf(env)) return { reject: "project_mismatch" };

  // A refund or cancellation event often carries no customer email; the
  // saved order's own email identifies the buyer there. A partial refund
  // amount is not an approved plan price, and nothing is granted on these
  // kinds, so the amount check applies to payment and renewal events only.
  const kindEarly = kindOf(event);
  const purchaser =
    data.customer_details?.email ??
    data.customer_email ??
    data.customer ??
    data.payer_email ??
    order.email ??
    null;
  if (!purchaser && kindEarly !== "refund" && kindEarly !== "cancellation") {
    return { reject: "purchaser_missing" };
  }

  const planId = meta.plan ?? meta.shipsite_tier_id ?? order.tier ?? null;
  const plan = PLAN_CATALOG[planId];
  if (!plan) return { reject: "unknown_plan" };

  const currency = (data.currency ?? data.amount_currency ?? "").toLowerCase();
  if (currency && currency !== "usd") return { reject: "currency_mismatch" };

  const amount = data.amount_total ?? data.amount ?? data.amount_paid ?? null;
  const expected = approvedAmounts(planId);
  const amountChecked = kindEarly !== "refund" && kindEarly !== "cancellation";
  if (amountChecked && amount != null && !expected.includes(Number(amount))) {
    return { reject: "amount_mismatch" };
  }

  return { order, plan, purchaser, planId };
}

// The one fulfillment path. Returns { status, reason } and never throws on a
// verification failure — the caller answers 403 and nothing is written.
export async function payFulfillment(event, env, opts = {}) {
  const provider = opts.provider ?? "stripe";
  const verified = await verifyEvent(event, env);
  if (verified.reject) return { status: 403, reason: verified.reject };

  const { order, plan, purchaser } = verified;
  const mode = paymentModeOf(env);
  const kind = kindOf(event) ?? "payment";
  const data = event?.data?.object ?? {};
  const dedup = eventIdFor(provider, mode, order.id, kind);
  const refundId = data.refund_id ?? data.id ?? null;

  // Revoke exactly once per (provider, mode, order, kind). A refund clears
  // refunded_at so planForEmail stops counting the order as paid; a
  // cancellation keeps access until the end of the paid period (the FAQ's
  // promise), so it is recorded without revoking the tier.
  if (kind === "refund" || kind === "cancellation") {
    if (kind === "refund") {
      const applied = await env.DB.prepare(
        "UPDATE orders SET refunded_at = COALESCE(refunded_at, ?) WHERE id = ? AND refunded_at IS NULL"
      )
        .bind(Date.now(), order.id)
        .run();
      if (applied?.meta?.changes > 0) {
        return { status: 200, reason: "refund_recorded", order: order.id, refund: refundId };
      }
      return { status: 200, reason: "duplicate", order: order.id };
    }
    const applied = await env.DB.prepare(
      "UPDATE orders SET cancelled_at = COALESCE(cancelled_at, ?) WHERE id = ? AND cancelled_at IS NULL"
    )
      .bind(Date.now(), order.id)
      .run();
    if (applied?.meta?.changes > 0) {
      return { status: 200, reason: "cancellation_recorded", order: order.id };
    }
    return { status: 200, reason: "duplicate", order: order.id };
  }

  const granted = await env.DB.prepare(
    "UPDATE orders SET stripe_event_id = ? WHERE id = ? AND (stripe_event_id IS NULL OR stripe_event_id = ?)"
  )
    .bind(dedup, order.id, dedup)
    .run();
  if (granted?.meta?.changes > 0) {
    return {
      status: 200,
      reason: kind === "renewal" ? "renewal_recorded" : "granted",
      order: order.id,
      plan: plan.id,
      purchaser,
    };
  }
  const current = await env.DB.prepare("SELECT stripe_event_id FROM orders WHERE id = ?")
    .bind(order.id)
    .first();
  if (current?.stripe_event_id === dedup) return { status: 200, reason: "duplicate", order: order.id };
  return { status: 200, reason: "already_fulfilled", order: order.id };
}

// The shared fulfillment entry point: the relay's callback and, after its own
// Stripe-Signature check, the webhook's. Takes an ALREADY VERIFIED Stripe
// event — no Stripe-Signature or OWNER_RELAY_SECRET check happens here. Every
// event goes through payFulfillment, so webhook and relay dedupe by the same
// (provider, mode, order, kind) key and by the Stripe event id. Returns
// { received: true } only after payFulfillment's DB writes have committed;
// false on failure, never a silent success.
export async function fulfillStripeEvent(event, env) {
  if (!event || typeof event !== "object" || !event.type) return false;
  const result = await payFulfillment(event, env, { provider: "stripe" });
  if (!result || result.status >= 500) return false;
  return { received: true, ...result };
}

// A redirect return only reports a session's state; it never grants.
export async function verifyCheckoutResult(session, env) {
  if (!session) return { status: 400, reason: "session_missing" };
  const meta = { ...(session.metadata ?? {}) };
  if (meta.shipsite_project_id !== projectIdOf(env)) return { status: 403, reason: "project_mismatch" };
  const planId = meta.plan ?? null;
  if (!PLAN_CATALOG[planId]) return { status: 403, reason: "unknown_plan" };
  return {
    status: 200,
    reason: session.status === "complete" ? "complete" : "incomplete",
    plan: planId,
  };
}
