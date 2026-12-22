// Existing order tiers are authoritative for both monthly and annual plans.
// A purchase timestamp is not a membership end date.
export function csvLimitForPlan(plan) {
  return plan === "business" ? 200 : plan === "pro" ? 50 : 0;
}

// No shipment values, codes or file contents are sent. One successful local
// export reservation is identified by an opaque random UUID from the browser.
export async function reserveCsvExport(db, email, tier, requestId) {
  const limit = csvLimitForPlan(tier);
  if (!limit) return { ok: false, status: 403, error: "not_entitled" };
  const month = new Date().toISOString().slice(0, 7);
  // D1 batches are transactional. Reuse the shipment site's existing counter,
  // preserving past usage. A retry may reuse a receipt even at the limit or after a UTC month change.
  const [, , , , result] = await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS csv_export_usage (email TEXT NOT NULL, month TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(email,month))"),
    db.prepare("CREATE TABLE IF NOT EXISTS csv_export_receipts (email TEXT NOT NULL, month TEXT NOT NULL, request_id TEXT NOT NULL, ordinal INTEGER NOT NULL, PRIMARY KEY(email,request_id), UNIQUE(email,month,ordinal))"),
    db.prepare(
      "INSERT INTO csv_export_receipts (email,month,request_id,ordinal) " +
      "SELECT o.id, ?, ?, COALESCE(u.used,0)+1 FROM orders o " +
      "LEFT JOIN csv_export_usage u ON u.email=o.id AND u.month=? " +
      "WHERE o.id=? AND o.tier=? AND COALESCE(u.used,0) < ? " +
      "ON CONFLICT(email,request_id) DO NOTHING"
    ).bind(month, requestId, month, email, tier, limit),
    db.prepare(
      "INSERT INTO csv_export_usage (email,month,used) " +
      "SELECT email,month,ordinal FROM csv_export_receipts WHERE email=? AND month=? AND request_id=? " +
      "ON CONFLICT(email,month) DO UPDATE SET used=MAX(csv_export_usage.used,excluded.used)"
    ).bind(email, month, requestId),
    db.prepare(
      "SELECT u.used,r.ordinal FROM orders o LEFT JOIN csv_export_usage u ON u.email=o.id AND u.month=? " +
      "LEFT JOIN csv_export_receipts r ON r.email=o.id AND r.request_id=? " +
      "WHERE o.id=? AND o.tier=?"
    ).bind(month, requestId, email, tier),
  ]);
  const row = result.results?.[0];
  if (!row) return { ok: false, status: 403, error: "not_entitled" };
  if (!row.ordinal) return { ok: false, status: 429, error: "exceeded", limit, remaining: 0 };
  return { ok: true, limit, remaining: Math.max(0, limit - Number(row.used ?? 0)) };
}
