// Post-launch probe: POST a message through the site's own contact route and
// check the preview D1 row behind it. Run: node scripts/qa-contact-probe.mjs
import { handleApi } from "../backend/routes.mjs";
import { execSync } from "node:child_process";

const email = `probe-${Date.now()}@example.com`;
const message = `shipsite probe ${Date.now()} — verifying contact storage.`;
const request = new Request("https://example.com/api/_site/contact", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, message }),
});
const env = { DB: { __remote: true } };

// The insert itself: run against the preview database, exactly as the Worker
// does, so a failure here is the failure QA saw.
const sql =
  "SELECT id, email, substr(message,1,40) AS m, created_at FROM shipsite_contact_messages WHERE email = " +
  JSON.stringify(email) +
  " ORDER BY created_at DESC LIMIT 1";

try {
  // rate-limit + validation first, via the real handler but with a stub DB that
  // records what it was asked to run, then replay against the remote database.
  const calls = [];
  const stub = {
    prepare: (q) => ({
      bind: (...args) => ({
        all: async () => {
          calls.push({ q, args, kind: "all" });
          return { results: [{ n: 0 }] };
        },
        run: async () => {
          calls.push({ q, args, kind: "run" });
          return { success: true };
        },
      }),
    }),
  };
  const res = await handleApi(request, { DB: stub });
  const body = await res.json();
  console.log("handler:", res.status, JSON.stringify(body));
  const insert = calls.find((c) => c.kind === "run" && /INSERT INTO shipsite_contact_messages/.test(c.q));
  if (!insert) {
    console.log("NO INSERT REQUESTED — statements:", JSON.stringify(calls.map((c) => c.q)));
  } else {
    console.log("insert args:", JSON.stringify(insert.args));
    // Replay the exact insert against the preview database.
    const values = insert.args.map((v) =>
      typeof v === "number" ? String(v) : JSON.stringify(v)
    );
    const sqlRun = insert.q.replace(/\?/g, () => values.shift());
    const out = execSync(
      `npx wrangler d1 execute DB --env preview --remote --command ${JSON.stringify(sqlRun)}`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    console.log("remote insert:", out.trim().split("\n").slice(0, 8).join("\n"));
  }
  const out = execSync(
    `npx wrangler d1 execute DB --env preview --remote --command ${JSON.stringify(sql)}`,
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  );
  console.log("remote select:", out.trim());
} catch (error) {
  console.error("probe failed:", error?.stderr ?? error?.message ?? error);
  process.exitCode = 1;
}
