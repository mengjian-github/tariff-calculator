"use client";

// The pricing grid: four plans, monthly and yearly, with a period toggle.
// Both sets stay in the page's HTML; the toggle only switches which one
// shows. The site launches free first: paid plans stay listed but nothing
// is purchasable yet, so each tier shows a plain "coming soon" note.
import { useState } from "react";

import type { UiStrings } from "@/lib/ui-strings";
import { ENTRY_TIER_ID, entryOffer } from "@/lib/paywall-offer";

/** This plan's own checkout link; the contract's entry offer uses its own. */
function checkoutHref(product: string): string {
  return `/api/pay/checkout?plan=${product}`;
}

/** The funnel marks every paid call to action carries. */
function checkoutMarks(product: string, offerId?: string): Record<string, string> {
  const marks: Record<string, string> = {
    "data-shipsite-checkout": "",
    "data-product": product,
    "data-shipsite-cta": "",
    "data-shipsite-moment": "page",
  };
  if (offerId) marks["data-shipsite-offer"] = offerId;
  return marks;
}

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
    big: "$7",
    then: "after a 7-day free trial, then $7/mo",
    billed: "no card needed to start. Cancel anytime.",
    lead: "For importers who quote a handful of shipments at a time.",
    featured: true,
  },
  {
    product: "studio",
    title: "Studio",
    big: "$19",
    then: "$19/mo",
    billed: "billed monthly. Cancel anytime.",
    lead: "For brokers and larger catalogs that run bigger batches.",
  },
];

const YEARLY: Tier[] = [
  {
    product: "pro-yearly",
    title: "Pro yearly",
    big: "$5.83",
    then: "$5.83/mo",
    billed: "billed $70 yearly. Save about 17% against monthly billing.",
    lead: "The same Pro features on annual billing.",
  },
  {
    product: "studio-yearly",
    title: "Studio yearly",
    big: "$15.83",
    then: "$15.83/mo",
    billed: "billed $190 yearly. Save about 17% against monthly billing.",
    lead: "The same Studio features on annual billing.",
  },
];

function TierCard({ tier, t }: { tier: Tier; t: UiStrings }) {
  const lead = tier.product === ENTRY_TIER_ID;
  const href = lead ? entryOffer()?.href ?? checkoutHref(tier.product) : checkoutHref(tier.product);
  return (
    <article className={tier.featured ? "tier-card tier-card-featured" : "tier-card"}>
      <h3>{tier.title}</h3>
      <p className="tier-lead">{tier.lead}</p>
      <p className="tier-price">
        <span className="tier-big">{tier.big}</span>
        <span className="tier-unit">{t.pricingPerMonth}</span>
        {tier.struck ? <s className="tier-struck">{tier.struck}</s> : null}
      </p>
      <p className="tier-then">{tier.then}</p>
      <p className="tier-billed">{tier.billed}</p>
      <ul className="tier-points">
        {tier.product.startsWith("studio") ? (
            <>
              <li>300 saved calculations</li>
              <li>100 tracked HTS codes</li>
              <li>CSV exports, 100 rows per batch</li>
            </>
          ) : (
            <>
              <li>50 saved calculations</li>
              <li>20 tracked HTS codes</li>
              <li>CSV exports, 10 rows per batch</li>
            </>
          )}
      </ul>
      <a
        className={lead ? "ss-primary tier-buy" : "ss-secondary tier-buy"}
        href={href}
        {...(lead ? checkoutMarks(ENTRY_TIER_ID, entryOffer()?.id) : {})}
      >
        {lead && entryOffer() ? entryOffer()!.button : t.pricingChooseYearly}
      </a>
      {lead ? <p className="tier-terms">{entryOffer()?.terms}</p> : null}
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
      {/* The shared feature belongs to every plan, so it is stated once for
          the whole grid, not once per card. */}
      <ul className="tier-points">
        <li>Full HTS snapshot search and duty breakdowns</li>
      </ul>
      <p className="tier-compare">Also available: Studio at $19/mo.</p>
    </div>
  );
}
