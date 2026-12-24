// Shared placement rules for a page's plan controls.
//
// A credit ladder page sells one tool's credits as rows in a column: the
// rows are the sizes a visitor picks from (data-shipsite-plan-option, one
// per row) and the column carries the single checkout link that buys the
// selected row. A ladder page is the only page whose tiers are rows
// rather than cards; the pricing page keeps its own per-tier CTAs.
export const CREDIT_LADDER_PAGE_RULE = {
  // No page of this site is a credit ladder today: the pricing page sells the
  // four plans as tier cards, one checkout link per tier. The rule below is
  // the shape a ladder page must take if one is ever added.
  tierPresentation: "ladder" as const,
  optionSelector: "[data-shipsite-plan-option]",
  optionAttribute: "data-product",
  checkoutSelector: "[data-shipsite-checkout]",
};
