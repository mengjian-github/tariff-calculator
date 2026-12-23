// Page roles the platform's account and checkout controls key off. The
// product this site sells is a subscription ladder: one visitor account,
// monthly and yearly tiers for the same two plans, and a CSV credit ladder
// (shared/page-roles.ts CREDIT_LADDER_PAGE_RULE) where a size is a row the
// one checkout in its column buys.
export type PageRole =
  | "home"
  | "pricing"
  | "credit-ladder"
  | "tool"
  | "content"
  | "contact"
  | "legal"
  | "account";

/**
 * The credit ladder: a column of one checkout link whose selected row
 * (data-shipsite-plan-option, data-product="<tier id>") the link buys. Free
 * exports are never a product, so the ladder never touches the free tool's
 * own export; it is the paid ladder's own page.
 */
export const CREDIT_LADDER_PAGE_RULE = {
  path: "/pricing/credits/",
  pageRole: "credit-ladder" as const,
  rows: [
    { id: "credit_100", label: "100 CSV exports", amountUsd: 30 },
    { id: "credit_500", label: "500 CSV exports", amountUsd: 120 },
  ],
  cta: "Buy these CSV exports",
} as const;

/** Which role a pathname carries. */
export function pageRoleFor(pathname: string): PageRole {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/pricing/credits") return CREDIT_LADDER_PAGE_RULE.pageRole;
  if (path === "/pricing") return "pricing";
  if (path === "/") return "home";
  if (path === "/contact") return "contact";
  if (path.startsWith("/privacy") || path.startsWith("/terms") || path.startsWith("/refund") || path.startsWith("/cookies")) return "legal";
  return "content";
}
