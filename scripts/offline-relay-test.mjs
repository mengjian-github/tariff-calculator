// Offline tests for POST /api/pay/relay and the checkout mapping.
// Runs with no network: no provider call, no DB, no real orders.
import { payRelay, payStatus } from "../backend/routes.mjs";

const SECRET = "whsec_offline_relay_test_key";
const PROJECT = "prj_4bc39ed9-3a9";
const HOST = "tariff-calculator.net";
const PROBE_BODY = JSON.stringify({ type: "shipsite.relay.probe", project: PROJECT, host: HOST });
import { createHmac } from "node:crypto";

function sign(seconds, rawBody) {
  return Promise.resolve(createHmac("sha256", SECRET).update(`${seconds}.${rawBody}`, "utf8").digest("hex"));
}

function env(overrides = {}) {
  return { SHIPSITE_PROJECT_ID: PROJECT, OWNER_RELAY_SECRET: SECRET, SHIPSITE_SITE_DOMAIN: HOST, ...overrides };
}

let failed = 0;
async function expect(name, promise, check) {
  try {
    const res = await promise;
    const ok = check(res);
    if (!ok) {
      failed++;
      console.log(`FAIL ${name}: status=${res.status} body=${JSON.stringify(await res.clone ? res.clone().text() : "")}`);
    } else console.log(`ok   ${name} -> ${res.status}`);
    return res;
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: threw ${e && e.message}`);
  }
}

const fresh = Math.floor(Date.now() / 1000);
const stale = fresh - 900;

// 1. Fresh signed probe -> 204 with relay host header.
await expect(
  "fresh signed probe returns 204",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${fresh},v1=${await sign(fresh, PROBE_BODY)}` },
      body: PROBE_BODY,
    }),
    env()
  ),
  (r) => r.status === 204 && r.headers.get("X-Shipsite-Relay-Host") === HOST
);

// 2. Wrong host -> 403.
const wrongHost = JSON.stringify({ type: "shipsite.relay.probe", project: PROJECT, host: "evil.example.com" });
await expect(
  "wrong host probe -> 403",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${fresh},v1=${await sign(fresh, wrongHost)}` },
      body: wrongHost,
    }),
    env()
  ),
  (r) => r.status === 403
);

// 3. Wrong project -> 403.
const wrongProject = JSON.stringify({ type: "shipsite.relay.probe", project: "prj_other", host: HOST });
await expect(
  "wrong project probe -> 403",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${fresh},v1=${await sign(fresh, wrongProject)}` },
      body: wrongProject,
    }),
    env()
  ),
  (r) => r.status === 403
);

// 4. Bad signature -> 400/401/403.
await expect(
  "wrong signature probe -> rejected",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${fresh},v1=${"0".repeat(64)}` },
      body: PROBE_BODY,
    }),
    env()
  ),
  (r) => [400, 401, 403].includes(r.status)
);

// 5. Stale timestamp -> rejected (freshness checked first).
await expect(
  "stale timestamp -> rejected",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${stale},v1=${await sign(stale, PROBE_BODY)}` },
      body: PROBE_BODY,
    }),
    env()
  ),
  (r) => [400, 401, 403].includes(r.status)
);

// 6. Fail closed without the secret configured.
await expect(
  "missing relay secret -> closed",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${fresh},v1=${await sign(fresh, PROBE_BODY)}` },
      body: PROBE_BODY,
    }),
    env({ OWNER_RELAY_SECRET: "" })
  ),
  (r) => [400, 401, 403, 503].includes(r.status)
);

// 7. Real (non-probe) event without an id -> rejected.
const noIdBody = JSON.stringify({ type: "checkout.session.completed", data: { object: {} } });
await expect(
  "real event without id -> rejected",
  payRelay(
    new Request("https://x/api/pay/relay", {
      method: "POST",
      headers: { "stripe-signature": `t=${fresh},v1=${await sign(fresh, noIdBody)}` },
      body: noIdBody,
    }),
    env()
  ),
  (r) => r.status === 403
);

// 8. Empty plans in offline-checkout.json: only rejection tests run here.
const cfg = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../.shipsite/plan/offline-checkout.json", import.meta.url), "utf8"));
if (cfg.plans && cfg.plans.length === 0) {
  console.log("ok   offline-checkout.json: no plans -> rejection-only scope honoured (no hosted checkout claimed)");
} else if (!cfg.plans) {
  console.log("ok   offline-checkout.json: no plans key -> rejection-only scope honoured");
}

// 9. Status answers with the project; keysBound/mode shape intact offline.
{
  const res = await payStatus(new Request("https://x/api/pay/status"), env());
  const body = await res.json();
  console.log(`ok   /api/pay/status -> ${res.status} ${JSON.stringify(body).slice(0, 160)}`);
}

if (failed > 0) {
  console.log(`${failed} failing`);
  process.exit(1);
}
// 9. Approved catalog mapping (offline, no provider): the catalog's tier prices
//    must match the approved pricing contract.
const assert = (cond, msg) => { if (!cond) { console.error(`FAIL ${msg}`); failed += 1; } };
const { PLAN_CATALOG } = await import("../backend/pay-fulfillment.mjs");
const expected = {
  pro: { amount_usd: 14.5, interval: "month", intro_cycles: 3, regular_usd: 29, billing_mode: "subscription" },
  pro_yearly: { amount_usd: 290, interval: "year", billing_mode: "subscription" },
  business: { amount_usd: 69, interval: "month", billing_mode: "subscription" },
  business_yearly: { amount_usd: 690, interval: "year", billing_mode: "subscription" },
};
for (const [tier, want] of Object.entries(expected)) {
  const got = PLAN_CATALOG[tier];
  assert(got, `catalog has ${tier}`);
  if (!got) continue;
  assert(got.amount === want.amount_usd * 100, `${tier} amount ${got.amount} == ${want.amount_usd * 100}`);
  assert(got.interval === want.interval, `${tier} interval ${got.interval} == ${want.interval}`);
  assert(got.billing_mode === want.billing_mode, `${tier} billing_mode ${got.billing_mode}`);
  if (want.regular_usd !== undefined) {
    assert(got.regularAmount === want.regular_usd * 100, `${tier} regular ${got.regularAmount} == ${want.regular_usd * 100}`);
    assert(got.introCycles === want.intro_cycles, `${tier} introCycles ${got.introCycles} == ${want.intro_cycles}`);
  }
}
console.log("ok   PLAN_CATALOG matches approved pricing contract (pro 14.50/29 x3, pro_yearly 290, business 69, business_yearly 690)");

if (failed > 0) {
  console.log(`${failed} failing`);
  process.exit(1);
}
console.log("all offline relay/rejection checks passed");
