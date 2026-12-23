"use client";

import { useState } from "react";
import { CREDIT_LADDER_PAGE_RULE, creditPlanOption } from "@/shared/page-roles";

export type CreditLadderOption = {
  id: string;
  name: string;
  amountUsd: number;
};

const OPTIONS: CreditLadderOption[] = CREDIT_LADDER_PAGE_RULE.rowIds.map((id) => {
  const row = creditPlanOption(id);
  if (!row) throw new Error(`unknown credit option ${id}`);
  return {
    id: row.id,
    name: row.name,
    amountUsd: Number((row.amountUsdCents / 100).toFixed(2)),
  };
});

// The credit ladder: Pro's 50-credit and 500-credit sizes as rows inside the
// column whose one checkout link buys the selected row (page-role decision,
// shared/page-roles.ts). Both rows are in the page's HTML; the checkout link
// carries the selected tier's id, so it always buys what the row selected.
export default function CreditsLadder({ className = "" }: { className?: string }) {
  const [selected, setSelected] = useState(CREDIT_LADDER_PAGE_RULE.defaultRowId);
  const option = OPTIONS.find((o) => o.id === selected) ?? OPTIONS[0];
  const checkoutHref = `/api/pay/checkout?plan=${encodeURIComponent(option.id)}`;

  return (
    <section className={className} data-credit-ladder="">
      <ul data-credit-ladder-rows="" className="credits-ladder-rows">
        {OPTIONS.map((o) => {
          const isSelected = o.id === selected;
          return (
            <li key={o.id}>
              <button
                type="button"
                data-shipsite-plan-option=""
                data-product={o.id}
                data-selected={isSelected ? "true" : "false"}
                aria-pressed={isSelected}
                onClick={() => setSelected(o.id)}
                className="credits-ladder-row"
              >
                <span className="credits-ladder-name">{o.name}</span>
                <span className="credits-ladder-amount">
                  ${o.amountUsd.toFixed(2).replace(/\.00$/, "")}
                </span>
                <span className="credits-ladder-state">{isSelected ? "Selected" : "Select"}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="credits-ladder-buy">
        <a
          href={checkoutHref}
          data-shipsite-checkout=""
          data-product={option.id}
          className="btn btn--primary credits-ladder-checkout"
        >
          Buy {option.name}
        </a>
        <p className="credits-ladder-note">
          One checkout for the selected size — {option.name} at ${option.amountUsd.toFixed(2).replace(/\.00$/, "")}.
        </p>
      </div>
    </section>
  );
}
