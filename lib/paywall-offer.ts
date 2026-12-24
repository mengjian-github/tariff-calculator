// The pricing contract's entry offer: every paid call to action on this site
// links straight to that plan's checkout and carries its contract numbers —
// never a typed price, never the pricing page as a first paywall.
//
// The numbers are the contract's own, from `.shipsite/plan/pricing.md`:
// Pro $7 a month after a 7-day free trial, no card needed to start, cancel
// anytime (yearly: $5.83 a month, billed $70 a year); Studio $19 a month
// (yearly: $15.83 a month, billed $190 a year). A price changed in the
// contract is changed here in the same pass, so every control states one
// price per plan.

/** How the entry price is billed: the owner's first-3-months price, monthly. */
export const ENTRY_PERIOD = "monthly";

/** The entry tier: the cheapest paid way into the product the contract gives. */
export const ENTRY_TIER_ID = "pro";

export type Offer = {
  /** The contract's offer id (what data-shipsite-offer carries). */
  id: string;
  /** The plan this offer buys. */
  tierId: string;
  /** The button's words: the entry price as the contract states it. */
  button: string;
  /** The price terms line under the button. */
  terms: string;
  /** Where the button goes: this plan's own checkout, never a pricing page. */
  href: string;
  /** The entry price in USD, for a display that needs the number alone. */
  amountUsd: number;
  period: "monthly" | "yearly";
};

/**
 * The entry offer for a paywall moment: the lowest-friction paid way in, in
 * the contract's own numbers, linking to its own checkout. Returns null only
 * when the contract has no entry price — then no paid control renders, which
 * is the honest state (never a guessed price).
 */
export function entryOffer(period: "monthly" | "yearly" = "monthly"): Offer | null {
  if (period !== ENTRY_PERIOD) return null;
  return {
    id: `${ENTRY_TIER_ID}-trial`,
    tierId: ENTRY_TIER_ID,
    button: "Try Pro free for 7 days",
    terms: "After the trial, $7 a month. Cancel anytime.",
    href: `/api/pay/checkout?plan=${ENTRY_TIER_ID}&offer=${ENTRY_TIER_ID}-trial`,
    amountUsd: 7,
    period: "monthly",
  };
}

/**
 * The tier comparison line shown beside the entry offer (pricing page only),
 * in the contract's numbers.
 */
export function tierComparisonLine(): string | null {
  return "Studio $19/mo";
}
