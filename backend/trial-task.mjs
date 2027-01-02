// Server-only trial_task settlement rows for this site's metered jobs.
//
// This site's tool runs in the browser; the one server-side logical job with
// reliable server evidence is the CSV export reservation (backend/csv-usage.mjs
// already reserves the paid entitlement transactionally and deduplicates
// retries by the client's opaque requestId). Everything recorded here comes
// from that reservation — never from a lane guess, a page claim, a price or
// the account's current plan. Nothing here is reachable from the browser:
// backend/routes.mjs drops any "trial_task" name arriving at /api/_site/events.
//
// One row per logical job, keyed by an id derived from the job itself so a
// retry (or a duplicate settlement) inserts nothing: the row id is
//   evs_ + first 16 lowercase hex of SHA-256 of
//   JSON.stringify(["trial_task", SHIPSITE_PROJECT_ID, stableJobId])
// inserted with INSERT OR IGNORE against the unique event_id index.

const sha256Hex = async (text) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/**
 * Settle one logical job. `access` is "paid" or "free" from the entitlement
 * actually reserved; `outcome` is "ok" only for a usable delivery (the
 * reservation granted) else "error"; `hit` is 1 once the account reaches its
 * allowance limit; `allowance` carries the free limit per 30 days when one
 * applies. Unknowns stay null. Never throws: measurement must not fail a job.
 */
export async function recordTrialTask(env, job) {
  try {
    const projectId = String(env?.SHIPSITE_PROJECT_ID ?? "");
    if (!projectId || !env?.DB || !job?.requestId) return;
    const stableJobId = await sha256Hex(String(job.requestId));
    const rowId =
      "evs_" +
      (await sha256Hex(JSON.stringify(["trial_task", projectId, stableJobId]))).slice(0, 16);
    const body = {
      project_id: projectId,
      job_id: stableJobId,
      access: job.access === "paid" || job.access === "free" ? job.access : null,
      outcome: job.outcome === "ok" || job.outcome === "error" ? job.outcome : null,
      cost_micros: Number.isFinite(job.costMicros) ? job.costMicros : null,
      allowance: Number.isFinite(job.allowance) ? job.allowance : null,
      hit: job.hit ? 1 : 0,
      // Only an ISO date since continuous, complete measurement under this
      // policy; this site has no such history yet, so it stays null.
      covered_from: null,
      ...(env.SHIPSITE_EVENT_VERSION ? { site_version_id: env.SHIPSITE_EVENT_VERSION } : {}),
    };
    await env.DB.prepare(
      "INSERT OR IGNORE INTO shipsite_events (name, path, props, sid, created_at, event_id) " +
        "VALUES ('trial_task', '/api/export/csv', ?, NULL, ?, ?)"
    )
      .bind(JSON.stringify(body), Date.now(), rowId)
      .run();
  } catch {
    // settlement must never fail the job it measures
  }
}
