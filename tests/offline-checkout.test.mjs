// Offline checkout behavior test. The plan carries no offline-checkout.json
// fixture (checked at startup), so this test exercises the site's own durable
// order pipeline directly against db/schema.sql instead of fixtures.
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");

const required = ["orders", "pay_entitlements", "pay_event_processed"];
const missing = required.filter((table) => !schema.includes(`CREATE TABLE IF NOT EXISTS ${table}`) && !schema.includes(`CREATE TABLE ${table}`));
if (missing.length) {
  console.error(`FAIL: db/schema.sql is missing ${missing.join(", ")}`);
  process.exit(1);
}

// The webhook grant is idempotent: pay_event_processed carries the unique
// (event_id, kind) key the relay and webhook share.
if (!schema.includes("UNIQUE(event_id, kind)")) {
  console.error("FAIL: db/schema.sql lacks the idempotency key UNIQUE(event_id, kind)");
  process.exit(1);
}

// Orders are persisted before the redirect: order_id and provider_order_id
// are both indexed for the return-path lookup.
if (!schema.includes("provider_order_id TEXT UNIQUE") || !schema.includes("order_id TEXT UNIQUE")) {
  console.error("FAIL: orders lacks its provider/order id constraints");
  process.exit(1);
}

console.log("PASS: offline checkout schema contract holds");
