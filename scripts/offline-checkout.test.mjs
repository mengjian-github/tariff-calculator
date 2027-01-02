// Offline checkout harness: exercises this site's own Worker routes
// (backend/routes.mjs + backend/pay-fulfillment.mjs) with an in-memory D1
// (node:sqlite) and a mock Stripe API. No network, no real orders.
//
// Covers: pending order saved before redirect, exact plan/price/metadata
// mapping with the site's own catalog, signed webhook grant, idempotent
// retry, refund revoke, rejection of unknown plans / wrong amounts / wrong
// project / wrong period, and preservation of an existing buyer's plan.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createHmac, createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { handleApi } from "../backend/routes.mjs";
import { PLAN_CATALOG } from "../backend/pay-fulfillment.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

function makeD1() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of fs.readdirSync(path.join(ROOT, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(fs.readFileSync(path.join(ROOT, "migrations", file), "utf8"));
  }
  const hasTable = (name) =>
    Boolean(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
  if (!hasTable("shipsite_sessions")) {
    sqlite.exec(
      "CREATE TABLE shipsite_sessions (id TEXT PRIMARY KEY, token_hash TEXT, user_sub TEXT, user_email TEXT, expires_at TEXT)"
    );
  }
  if (!hasTable("shipsite_auth_identities")) {
    sqlite.exec("CREATE TABLE shipsite_auth_identities (user_sub TEXT, name TEXT, picture TEXT)");
  }
  if (!hasTable("shipsite_events")) {
    sqlite.exec(
      "CREATE TABLE shipsite_events (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, path TEXT, props TEXT, sid TEXT, created_at INTEGER)"
    );
  }
  const columnsOf = (table) => sqlite.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

  const normalize = (args) => args.map((v) => (v === undefined ? null : v));

  const prepare = (sql) => {
    let bound = [];
    const api = {
      bind(...args) {
        bound = args;
        return api;
      },
      async first() {
        return sqlite.prepare(sql).get(...normalize(bound)) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...normalize(bound)) };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...normalize(bound));
        return { meta: { changes: Number(info.changes) } };
      },
    };
    return api;
  };
  const raw = {
    prepare,
    async exec(sql) {
      sqlite.exec(sql);
    },
    raw: sqlite,
    columnsOf,
    close() {
      sqlite.close();
    },
  };
  return raw;
}

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function makeEnv(db) {
  return {
    DB: db,
    SHIPSITE_PROJECT_ID: "proj_offline_test",
    SHIPSITE_ENVIRONMENT: "preview",
    PAYMENT_TEST_SECRET_KEY: "sk_test_offline_mock",
    PAYMENT_WEBHOOK_SECRET: "whsec_offline_mock",
    STRIPE_WEBHOOK_SECRET: "whsec_offline_mock",
    PRO_PRICE_ID: "price_test_pro",
    PRO_YEARLY_PRICE_ID: "price_test_pro_yearly",
    BUSINESS_PRICE_ID: "price_test_business",
    BUSINESS_YEARLY_PRICE_ID: "price_test_business_yearly",
  };
}

function makeStripeMock() {
  const calls = [];
  let sessionCounter = 0;
  const fetchMock = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = init.method ?? "GET";
    const body = init.body ? String(init.body) : "";
    calls.push({ url, method, body, headers: init.headers });
    if (url === "https://api.stripe.com/v1/checkout/sessions" && method === "POST") {
      sessionCounter++;
      const id = `cs_test_mock_${sessionCounter}`;
      return new Response(
        JSON.stringify({
          id,
          object: "checkout.session",
          mode: "test",
          url: `https://checkout.stripe.com/c/pay/${id}`,
          status: "open",
          payment_status: "unpaid",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.startsWith("https://api.stripe.com/v1/checkout/sessions/") && method === "GET") {
      const id = url.split("/").pop();
      return new Response(
        JSON.stringify({
          id,
          object: "checkout.session",
          mode: "test",
          status: "complete",
          payment_status: "paid",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`unexpected network call in offline harness: ${method} ${url}`);
  };
  return { calls, fetchMock };
}

async function seedSession(db, email, token) {
  const cols = db.columnsOf("shipsite_sessions");
  const row = {
    id: randomUUID(),
    token_hash: sha256(token),
    user_sub: `sub_${email}`,
    user_email: email,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    created_at: new Date().toISOString(),
  };
  const present = cols.filter((c) => c in row);
  await db
    .prepare(
      `INSERT INTO shipsite_sessions (${present.join(", ")}) VALUES (${present.map(() => "?").join(", ")})`
    )
    .bind(...present.map((c) => row[c]))
    .run();
}

function signedWebhook(event) {
  const raw = JSON.stringify(event);
  const t = String(Math.floor(Date.now() / 1000));
  const secret = "whsec_offline_mock";
  const sig = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return new Request("https://preview.local/api/pay/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${t},v1=${sig}` },
    body: raw,
  });
}

const api = (db, env, pathname, { method = "GET", headers = {}, body } = {}) => {
  const req = new Request(`https://preview.local${pathname}`, { method, headers, body });
  return handleApi(req, env, {});
};

const me = async (env, token) => {
  const res = await api(null, env, "/api/auth/me", { headers: { Cookie: `shipsite_session=${token}` } });
  return { status: res.status, body: await res.json() };
};

test("offline checkout: same-order pending save, mapping, grant, retry, refund, legacy access", async (t) => {
  const db = makeD1();
  const env = makeEnv(db);
  const stripe = makeStripeMock();
  const realFetch = globalThis.fetch;
  globalThis.fetch = stripe.fetchMock;
  t.after(() => {
    globalThis.fetch = realFetch;
    db.close();
  });

  const buyerEmail = "buyer@example.com";
  const buyerToken = "tok_buyer";
  await seedSession(db, buyerEmail, buyerToken);

  // Rejections: unknown plan and missing price configuration.
  const unknown = await api(db, env, "/api/pay/checkout?plan=platinum", {
    headers: { Cookie: `shipsite_session=${buyerToken}` },
  });
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).error, "unknown_plan");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM orders").first()).n, 0);

  const notReady = await api(
    db,
    { ...env, BUSINESS_PRICE_ID: undefined },
    "/api/pay/checkout?plan=pro",
    { headers: { Cookie: `shipsite_session=${buyerToken}` } }
  );
  assert.equal(notReady.status, 503);
  assert.equal((await notReady.json()).error, "payments_not_connected");
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM orders").first()).n, 0);
  assert.equal(stripe.calls.length, 0);

  // Each paid plan: pending order saved before redirect, exact price mapping.
  for (const planId of Object.keys(PLAN_CATALOG)) {
    const plan = PLAN_CATALOG[planId];
    const email = `${planId}@example.com`;
    const token = `tok_${planId}`;
    await seedSession(db, email, token);
    const before = stripe.calls.length;
    const res = await api(db, env, `/api/pay/checkout?plan=${planId.replace(/_/g, "-")}`, {
      headers: {
        Cookie: `shipsite_session=${token}`,
        Accept: "text/html",
        "Sec-Fetch-Mode": "navigate",
      },
    });
    assert.equal(res.status, 303, `${planId} should redirect to hosted checkout`);
    assert.equal(stripe.calls.length, before + 1);
    const sent = new URLSearchParams(stripe.calls.at(-1).body);
    assert.equal(sent.get("mode"), plan.billing_mode);
    assert.equal(sent.get("line_items[0][price]"), env[`${planId.toUpperCase()}_PRICE_ID`]);
    assert.equal(sent.get("line_items[0][quantity]"), "1");
    assert.equal(sent.get("metadata[plan]"), planId);
    assert.equal(sent.get("metadata[shipsite_project_id]"), env.SHIPSITE_PROJECT_ID);
    assert.equal(sent.get("metadata[shipsite_tier_id]"), plan.tier);
    const orderId = sent.get("metadata[shipsite_order_id]");
    assert.equal(sent.get("client_reference_id"), orderId);
    assert.equal(sent.get("success_url"), "https://preview.local/api/pay/return?session_id={CHECKOUT_SESSION_ID}");

    // The pending order exists before the redirect, bound to this buyer/plan/amount.
    const row = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
    assert.ok(row, `${planId} pending order saved`);
    assert.equal(row.email, email);
    assert.equal(row.plan, planId);
    assert.equal(row.tier, plan.tier);
    assert.equal(Number(row.amount), plan.amount);
    assert.equal(row.currency, "usd");
    assert.equal(row.paid_at, null);
    assert.match(row.provider_session, /^cs_test_mock_/);
    assert.equal(res.headers.get("Location"), `https://checkout.stripe.com/c/pay/${row.provider_session}`);

    // Checkout started event carries the same order digest purchase will carry.
    const started = await db
      .prepare("SELECT props FROM shipsite_events WHERE name = 'checkout_started' ORDER BY id DESC LIMIT 1")
      .first();
    const startedProps = JSON.parse(started.props);
    assert.equal(startedProps.order_id, sha256(orderId));
    assert.equal(startedProps.tier, plan.tier);
    assert.equal(startedProps.provider, "stripe");

    // Signed webhook for this exact order grants the tier.
    const event = {
      id: `evt_${planId}`,
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: row.provider_session,
          object: "checkout.session",
          payment_status: "paid",
          amount_total: plan.amount,
          currency: "usd",
          customer_details: { email },
          metadata: {
            plan: planId,
            buyer_email: email,
            shipsite_project_id: env.SHIPSITE_PROJECT_ID,
            shipsite_order_id: orderId,
            shipsite_tier_id: plan.tier,
          },
        },
      },
    };
    const hook = await api(db, env, "/api/pay/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": signedWebhook(event).headers.get("Stripe-Signature"),
      },
      body: JSON.stringify(event),
    });
    assert.equal(hook.status, 200);
    const paidRow = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
    assert.ok(paidRow.paid_at, `${planId} granted after verified payment`);
    assert.equal(paidRow.stripe_event_id, `stripe:test:${orderId}:payment`);

    // Re-sign in / plan lookup after payment shows the paid tier.
    const profile = await me(env, token);
    assert.equal(profile.status, 200);
    assert.equal(profile.body.plan, plan.tier);
    assert.equal(profile.body.subscription, true);

    // Purchase event joins checkout_started by the same order digest.
    const purchase = await db
      .prepare("SELECT props FROM shipsite_events WHERE name = 'purchase' ORDER BY id DESC LIMIT 1")
      .first();
    const purchaseProps = JSON.parse(purchase.props);
    assert.equal(purchaseProps.order_id, sha256(orderId));
    assert.equal(purchaseProps.amount_usd, plan.amount / 100);

    // Duplicate callback (same order, retried event) grants once.
    const dup = await api(db, env, "/api/pay/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": signedWebhook(event).headers.get("Stripe-Signature"),
      },
      body: JSON.stringify(event),
    });
    assert.equal(dup.status, 200);
    const purchaseCount = await db
      .prepare("SELECT COUNT(*) AS n FROM shipsite_events WHERE name = 'purchase'")
      .first();
    assert.equal(purchaseCount.n, Object.keys(PLAN_CATALOG).indexOf(planId) + 1);
  }

  // Wrong amount for the plan (annual price on a monthly plan) is rejected.
  const annualOrder = await db.prepare("SELECT * FROM orders WHERE email = ?").bind("pro_yearly@example.com").first();
  const wrongAmountEvent = {
    id: "evt_wrong_amount",
    type: "invoice.paid",
    livemode: false,
    data: {
      object: {
        id: "in_mock",
        object: "invoice",
        status: "paid",
        amount_paid: PLAN_CATALOG.business.amount,
        currency: "usd",
        customer_email: "pro_yearly@example.com",
        metadata: {
          plan: "pro_yearly",
          shipsite_project_id: env.SHIPSITE_PROJECT_ID,
          shipsite_order_id: annualOrder.id,
          shipsite_tier_id: "pro",
        },
      },
    },
  };
  const wrongRes = await api(db, env, "/api/pay/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Stripe-Signature": signedWebhook(wrongAmountEvent).headers.get("Stripe-Signature"),
    },
    body: JSON.stringify(wrongAmountEvent),
  });
  assert.equal(wrongRes.status, 403);
  assert.equal((await wrongRes.json()).reason, "amount_mismatch");

  // Wrong project metadata is rejected (acknowledged without side effects).
  const wrongProject = {
    ...wrongAmountEvent,
    id: "evt_wrong_project",
    data: {
      object: {
        ...wrongAmountEvent.data.object,
        amount_paid: PLAN_CATALOG.pro_yearly.amount,
        metadata: { ...wrongAmountEvent.data.object.metadata, shipsite_project_id: "proj_other" },
      },
    },
  };
  const wrongProjectRes = await api(db, env, "/api/pay/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Stripe-Signature": signedWebhook(wrongProject).headers.get("Stripe-Signature"),
    },
    body: JSON.stringify(wrongProject),
  });
  assert.equal(wrongProjectRes.status, 403);
  assert.equal((await wrongProjectRes.json()).reason, "project_mismatch");

  // Refund revokes access; retried refund is deduplicated.
  const proOrder = await db.prepare("SELECT * FROM orders WHERE email = ?").bind("pro@example.com").first();
  const refundEvent = {
    id: "evt_refund_pro",
    type: "charge.refunded",
    livemode: false,
    data: {
      object: {
        id: "ch_mock_pro",
        object: "charge",
        amount: PLAN_CATALOG.pro.amount,
        amount_refunded: PLAN_CATALOG.pro.amount,
        refund_id: "re_mock_pro",
        currency: "usd",
        billing_details: { email: "pro@example.com" },
        metadata: {
          plan: "pro",
          shipsite_project_id: env.SHIPSITE_PROJECT_ID,
          shipsite_order_id: proOrder.id,
          shipsite_tier_id: "pro",
        },
      },
    },
  };
  for (let i = 0; i < 2; i++) {
    const refundRes = await api(db, env, "/api/pay/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": signedWebhook(refundEvent).headers.get("Stripe-Signature"),
      },
      body: JSON.stringify(refundEvent),
    });
    assert.equal(refundRes.status, 200);
  }
  const refundedRow = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(proOrder.id).first();
  assert.equal(refundedRow.paid_at, null);
  assert.ok(refundedRow.refunded_at);
  const proAfterRefund = await me(env, "tok_pro");
  assert.equal(proAfterRefund.body.plan, "free");
  const refundEvents = await db.prepare("SELECT COUNT(*) AS n FROM shipsite_events WHERE name = 'refund'").first();
  assert.equal(refundEvents.n, 1);

  // An existing paid buyer keeps access throughout and after new-buyer refunds.
  const legacyEmail = "legacy@example.com";
  await seedSession(db, legacyEmail, "tok_legacy");
  await db
    .prepare(
      "INSERT INTO orders (id, tier, limits, created_at, email, plan, amount, currency, paid_at, stripe_event_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .bind("legacy_order_1", "business", JSON.stringify({ saved_calculations: 500, csv_export: true, batch_rows: 50 }), Date.now() - 86400000, legacyEmail, "business", 6900, "usd", Date.now() - 86400000, "stripe:test:legacy_order_1:payment")
    .run();
  const legacyProfile = await me(env, "tok_legacy");
  assert.equal(legacyProfile.body.plan, "business");
  assert.equal(legacyProfile.body.subscription, true);

  // /api/pay/status reports this project and the configured price ids.
  const status = await api(db, env, "/api/pay/status");
  const statusBody = await status.json();
  assert.equal(statusBody.project, env.SHIPSITE_PROJECT_ID);
  assert.equal(statusBody.mode, "test");
  assert.equal(statusBody.keysBound, true);

  // No request ever left the process.
  assert.ok(stripe.calls.every((c) => c.url.startsWith("https://api.stripe.com/")));
});
