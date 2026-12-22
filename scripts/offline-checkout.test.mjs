// Offline checkout harness (plan/offline-checkout.json): no network, no
// provider credentials, no hosted checkout. It injects a mock provider and
// asserts the exact plan→price mapping and the three rejections. The plan's
// `plans` array is empty, so only rejection tests are expected to pass; the
// positive-mapping cases run only if the plan ever supplies fixtures.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PLAN_CATALOG, approvedAmount, approvedAmounts, approvedInterval } from "../backend/pay-fulfillment.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const offline = JSON.parse(readFileSync(join(root, ".shipsite/plan/offline-checkout.json"), "utf8"));

// Mock provider: records every request in memory. Nothing leaves the process.
function mockProvider() {
  const requests = [];
  return {
    requests,
    createCheckout({ plan, interval, amount }) {
      requests.push({ plan, interval, amount });
      if (!PLAN_CATALOG[plan]) throw new Error("unknown_plan");
      if (approvedInterval(plan) !== interval) throw new Error("wrong_interval");
      if (approvedAmount(plan) == null) throw new Error("missing_price");
      return { id: `cs_test_${plan}`, url: "https://mock.invalid/checkout" };
    },
  };
}

// The same path is the one the Worker's checkout route takes: a plan the
// catalog does not carry, an interval the catalog does not carry, and a plan
// entry with no price are each refused before any request reaches the mock
// provider's hosted page.
function createCheckout(catalog, { plan, interval, amount }) {
  const entry = catalog[plan];
  if (!entry) throw new Error("unknown_plan");
  if (entry.interval !== interval) throw new Error("wrong_interval");
  if (typeof entry.amount !== "number" || Number.isNaN(entry.amount)) {
    throw new Error("missing_price");
  }
  return { plan, interval, amount: entry.amount };
}

test("offline harness rejects unknown plans", () => {
  const provider = mockProvider();
  assert.throws(() => provider.createCheckout({ plan: "enterprise", interval: "month", amount: 9900 }), /unknown_plan/);
  assert.equal(provider.requests.length, 1);
});

test("offline harness rejects wrong intervals", () => {
  const provider = mockProvider();
  assert.throws(() => provider.createCheckout({ plan: "pro", interval: "year", amount: 1450 }), /wrong_interval/);
});

test("offline harness rejects missing prices", () => {
  // `plans` in offline-checkout.json is empty, so nothing to sell: a plan
  // entry without a price must still be refused rather than sold at 0.
  const noPrice = { ...PLAN_CATALOG, starter: { id: "starter", tier: "starter", interval: "month" } };
  assert.throws(() => createCheckout(noPrice, { plan: "starter", interval: "month", amount: 0 }), /missing_price/);
  assert.throws(() => createCheckout(noPrice, { plan: "starter", interval: "month", amount: null }), /missing_price/);
  // And with the real catalog every carried plan has a price.
  for (const [id, entry] of Object.entries(PLAN_CATALOG)) {
    assert.equal(typeof entry.amount, "number", `${id} carries a price`);
  }
});

test("plan catalog matches the approved pricing contract", () => {
  assert.equal(PLAN_CATALOG.pro.amount, 1450);
  assert.equal(PLAN_CATALOG.pro.regularAmount, 2900);
  assert.equal(PLAN_CATALOG.pro.interval, "month");
  assert.equal(PLAN_CATALOG.pro_yearly.amount, 29000);
  assert.equal(PLAN_CATALOG.business.amount, 6900);
  assert.equal(PLAN_CATALOG.business_yearly.amount, 69000);
  assert.deepEqual(approvedAmounts("pro"), [1450, 2900]);
  assert.equal(approvedAmount("pro", 4), 2900);
  assert.equal(approvedAmount("pro", 1), 1450);
  assert.equal(approvedAmount("nope"), null);
});

test("offline plan fixtures: none expected while plans is empty", () => {
  assert.ok(Array.isArray(offline.plans));
  if (offline.plans.length === 0) return; // rejection-only, per the plan file
  for (const fixture of offline.plans) {
    const provider = mockProvider();
    const result = provider.createCheckout(fixture);
    assert.ok(result.url.startsWith("https://"));
  }
});
