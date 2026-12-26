"use client";

// The pricing grid: four plans, monthly and yearly, with a period toggle.
// Both sets stay in the page's HTML; the toggle only switches which one
// shows. The site launches free first: paid plans stay listed but nothing
// is purchasable yet, so each tier shows a plain "coming soon" note.
import { useState } from "react";

import type { UiStrings } from "@/lib/ui-strings";

type Tier = {
  product: string;
  title: string;
  big: string;
  struck?: string;
  then: string;
  billed: string;
  lead: string;
  featured?: boolean;
};

const MONTHLY: Tier[] = [
  {
    product: "pro",
    title: "Pro",
    big: "$14.50",
    struck: "$29",
    then: "then $29/mo",
    billed: "for the first 3 months, billed monthly. Cancel anytime.",
    lead: "For importers who quote a handful of shipments at a time.",
    featured: true,
  },
  {
    product: "business",
    title: "Business",
    big: "$69",
    then: "$69/mo",
    billed: "billed monthly. Cancel anytime.",
    lead: "For brokers and larger catalogs that run bigger batches.",
  },
];

const YEARLY: Tier[] = [
  {
    product: "pro-yearly",
    title: "Pro yearly",
    big: "$24",
    then: "$24/mo",
    billed: "billed $290 yearly. Save about 17% against monthly billing.",
    lead: "The same Pro features on annual billing.",
  },
  {
    product: "business-yearly",
    title: "Business yearly",
    big: "$57.50",
    then: "$57.50/mo",
    billed: "billed $690 yearly. Save about 17% against monthly billing.",
    lead: "The same Business features on annual billing.",
  },
];

function TierCard({ tier, t }: { tier: Tier; t: UiStrings }) {
  return (
    <article className={tier.featured ? "tier-card tier-card-featured" : "tier-card"}>
      <h3>{tier.title}</h3>
      <p className="tier-lead">{tier.lead}</p>
      <p className="tier-price">
        <span className="tier-big">{tier.big}</span>
        <span className="tier-unit">{t.pricingPerMonth}</span>
        {tier.struck ? <s className="tier-struck">{tier.struck}</s> : null}
      </p>
      <p className="tier-then">{tier.struck ? tier.then : null}</p>
      <p className="tier-billed">{tier.billed}</p>
      <ul className="tier-points">
        <li>
          {tier.product.startsWith("business")
            ? "500 saved calculations · 200 CSV exports /mo · 50 rows per batch"
            : "100 saved calculations · 50 CSV exports /mo · 10 rows per batch"}
        </li>
      </ul>
    </article>
  );
}

export function PricingTiers({ t }: { t: UiStrings }) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");

  return (
    <div className="pricing-plans">
      <div className="pricing-toggle" role="group" aria-label={t.pricingPeriodLabel}>
        <button
          type="button"
          className={period === "monthly" ? "pricing-period pricing-period-active" : "pricing-period"}
          aria-pressed={period === "monthly"}
          onClick={() => setPeriod("monthly")}
        >
          {t.pricingMonthly}
        </button>
        <button
          type="button"
          className={period === "yearly" ? "pricing-period pricing-period-active" : "pricing-period"}
          aria-pressed={period === "yearly"}
          onClick={() => setPeriod("yearly")}
        >
          {t.pricingYearly}
        </button>
      </div>
      <div className={period === "monthly" ? "tier-grid" : "tier-grid tier-grid-hidden"} data-period="monthly" hidden={period !== "monthly"}>
        {MONTHLY.map((tier) => (
          <TierCard key={tier.product} tier={tier} t={t} />
        ))}
      </div>
      <div className={period === "yearly" ? "tier-grid" : "tier-grid tier-grid-hidden"} data-period="yearly" hidden={period !== "yearly"}>
        {YEARLY.map((tier) => (
          <TierCard key={tier.product} tier={tier} t={t} />
        ))}
      </div>
      {/* The shared feature and the free-first status belong to every plan,
          so each is stated once for the whole grid, not once per card. */}
      <ul className="tier-points">
        <li>Full HTS snapshot search and duty breakdowns</li>
      </ul>
      <p className="tier-cta tier-cta-soon">Plans are not open for purchase yet — once checkout opens, the prices and terms shown here apply. Nothing to buy and no card charged today.</p>
    </div>
  );
}
