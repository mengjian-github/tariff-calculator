// Stripe Checkout creation, kept apart from the relay/webhook fulfillment so
// both can share one mapping from the approved price contract to the provider.
// Sales stay closed wherever public_sales is false; the free-first launch keeps
// this path dormant exactly as before (the Worker only answers a buyer the
// site itself redirects, which never happens while free-first is on).

// The approved pricing contract (pricing.md): the three tiers, their monthly
// and annual prices, all in whole cents, all recurring for now (the owner's
// intro-priced tier has not started: it begins 2026-12-22, first month $14.50).
// Free has no price and no provider product: it is a local entitlement, never
// sent to the provider.
export const PRICES = {
  pro: { amount: 2900, interval: "month", tier: "pro", label: "Pro" },
  pro_annual: { amount: 29000, interval: "year", tier: "pro", label: "Pro (annual)" },
  business: { amount: 6900, interval: "month", tier: "business", label: "Business" },
  business_annual: { amount: 69000, interval: "year", tier: "business", label: "Business (annual)" },
};

// The limits each tier grants (pricing.md: plans include). `csv_export` is
// counted server-side per month (backend/csv-usage.mjs) and is never sent to
// the provider.
export const TIERS = {
  free: { results_month: 50, lines_per_job: 250, rate_precision: "half-up", csv_export: false, csv_rows: 0 },
  pro: { results_month: 10000, lines_per_job: 50000, rate_precision: "exact", csv_export: true, csv_rows: 50 },
  business: { results_month: 100000, lines_per_job: 250000, rate_precision: "exact", csv_export: true, csv_rows: 200 },
};

export const ORDER_PERIODS = {
  month: "1 month",
  year: "1 year",
};

// Which plan (the PRD's plan ids) and period a checkout request names. The
// request is rejected for anything the contract does not name: an unknown plan,
// an unknown period, or a period the plan does not sell.
export function resolvePlan(planId, period) {
  const price = PRICES[planId];
  if (!price) return { error: "unknown_plan" };
  if (!period) return { error: "missing_period" };
  if (!ORDER_PERIODS[period]) return { error: "unknown_period" };
  if (price.interval !== period) return { error: "wrong_interval" };
  return { planId, price, plan: price.tier, interval: price.interval };
}

// Every checkout of this project carries its project id and the plan, so a
// later event can be matched back to this project's own order. The stamp goes
// on the session, on the subscription (recurring) and on the PaymentIntent
// (one-time packs), whichever the checkout creates.
export function checkoutFormFor({ planId, resolved, email, origin, projectId, orderId, mode = PAYMENT_MODES[planId] ?? "subscription" }) {
  const body = new URLSearchParams({
    mode,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(resolved.price.amount),
    "line_items[0][price_data][product_data][name]": `Tariff Calculator ${resolved.price.label}`,
    client_reference_id: email,
    "metadata[plan]": planId,
    "metadata[shipsite_project_id]": projectId ?? "",
    "metadata[shipsite_order_id]": orderId ?? "",
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing/`,
  });
  // The stamp goes on whichever object the checkout creates, so an event that
  // carries only that object (renewals, refunds) still matches this project.
  if (mode === "subscription") {
    body.set("line_items[0][price_data][recurring][interval]", resolved.interval);
    body.set("subscription_data[metadata][shipsite_project_id]", projectId ?? "");
    body.set("subscription_data[metadata][plan]", planId);
  } else {
    body.set("payment_intent_data[metadata][shipsite_project_id]", projectId ?? "");
    body.set("payment_intent_data[metadata][plan]", planId);
  }
  return body;
}
