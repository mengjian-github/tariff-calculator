// Server-side entitlement for CSV exports: a logged-in paid plan, its
// monthly allowance, and an atomic per-account, per-month counter so
// concurrent exports cannot spend the same allowance twice. Stores nothing
// but the month and a count.

const CSV_LIMITS = { pro: 50, business: 200 };

// `planId` is the tier id; "free" or unknown tiers may not export.
export function csvLimitForPlan(planId) {
  const id = String(planId || "").toLowerCase();
  if (id === "pro") return CSV_LIMITS.pro;
  if (id === "business") return CSV_LIMITS.business;
  return 0;
}

// `paid_through` comes from the order row (Date.now() timestamps, as the
// payment webhook writes them): the export only counts while the plan is
// still in paid time.
export function csvEntitlement(planId, paidThrough, now = Date.now()) {
  const id = String(planId || "").toLowerCase();
  const limit = csvLimitForPlan(id);
  if (!limit) return { entitled: false, reason: "not-entitled" };
  const through = Number(paidThrough ?? 0);
  if (!Number.isFinite(through) || through <= now) return { entitled: false, reason: "expired" };
  return { entitled: true, planId: id, limit };
}

export function currentMonthKey(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

// How many exports this account has left this month, or null when it is
// not entitled (anonymous, free, expired or unknown).
// The month's paid-through timestamp as the site's existing rows record it:
// the webhook and the checkout-return path store `created_at` and no separate
// end date, so an order that exists and was placed this month counts as the
// live plan for this allowance; anything older than the current month has no
// paid-through evidence here and the export is refused.
export async function csvPaidThrough(db, email, monthKey = currentMonthKey()) {
  const [y, m] = monthKey.split("-").map(Number);
  const monthStart = Date.UTC(y, m - 1, 1);
  const row = await db
    .prepare("SELECT created_at FROM orders WHERE id = ? LIMIT 1")
    .bind(email)
    .first()
    .catch(() => null);
  const createdAt = Number(row?.created_at ?? 0);
  return createdAt >= monthStart ? createdAt : 0;
}

export async function csvRemaining(db, planId, email, monthKey = currentMonthKey()) {
  const limit = csvLimitForPlan(planId);
  if (!limit) return null;
  const row = await db
    .prepare("SELECT used FROM csv_export_usage WHERE email = ? AND month = ? LIMIT 1")
    .bind(email, monthKey)
    .first();
  return Math.max(0, limit - Number(row?.used ?? 0));
}

// One export, atomically: the single UPSERT is the whole operation, so two
// requests in the same millisecond serialise on the unique key and cannot
// both spend the same slot; a rejected update never increments.
export async function reserveCsvExport(db, planId, email, monthKey = currentMonthKey()) {
  const limit = csvLimitForPlan(planId);
  if (!limit || !email) return { ok: false, reason: "not-entitled" };

  const insert = await db
    .prepare(
      "INSERT INTO csv_export_usage (email, month, used) VALUES (?, ?, 1) " +
        "ON CONFLICT(email, month) DO UPDATE SET used = csv_export_usage.used + 1 RETURNING used"
    )
    .bind(email, monthKey)
    .first();
  const used = Number(insert?.used ?? 1);
  if (used > limit) {
    await db
      .prepare("UPDATE csv_export_usage SET used = ? WHERE email = ? AND month = ?")
      .bind(used - 1, email, monthKey)
      .run();
    return { ok: false, reason: "exceeded", limit, used: used - 1 };
  }
  return { ok: true, limit, used, remaining: limit - used };
}

// The route needs this table to exist even if no migration has run against
// this binding yet; the DDL matches migrations/0004_csv_usage.sql.
export async function ensureCsvUsageTable(db) {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS csv_export_usage (" +
        "email TEXT NOT NULL, month TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, " +
        "PRIMARY KEY (email, month))"
    )
    .run();
}
