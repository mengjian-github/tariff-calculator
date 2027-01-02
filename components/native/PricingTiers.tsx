"use client";

// The pricing grid: four plans, monthly and yearly, with a period toggle.
// Both sets stay in the page's HTML; the toggle only switches which one
// shows. The site launches free first: paid plans stay listed but nothing
// is purchasable yet, so each tier shows a plain "coming soon" note.
import { useState } from "react";
import { useEffect } from "react";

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

function TierCard({ tier, t, salesOpen }: { tier: Tier; t: UiStrings; salesOpen: boolean }) {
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
      {/* The checkout link is part of the exported HTML (the readiness
          check needs it); it stays hidden and inert until the Worker's
          status answer confirms the payment keys and prices are bound. */}
      <a
        className="tier-cta"
        href={`/api/pay/checkout?plan=${tier.product}`}
        data-shipsite-checkout
        data-product={tier.product}
        hidden={!salesOpen}
        aria-hidden={!salesOpen || undefined}
        tabIndex={salesOpen ? undefined : -1}
      >
        Get {tier.title}
      </a>
      {/* The per-tier quotas (saved calculations, CSV exports, rows per
          batch) are stated once, in the "Plan limits" comparison table on
          this page — not repeated on every card. */}
    </article>
  );
}

export function PricingTiers({ t }: { t: UiStrings }) {
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  // Selling is gated on the Worker's own readiness answer: the checkout links
  // appear only when the payment keys and the tiers' platform prices are
  // bound. Until then the grid keeps its not-open-yet state, and nothing
  // starts a checkout.
  const [salesOpen, setSalesOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/pay/status", { headers: { accept: "application/json" }, cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (alive) setSalesOpen(Boolean(body?.ready)); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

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
          <TierCard key={tier.product} tier={tier} t={t} salesOpen={salesOpen} />
        ))}
      </div>
      <div className={period === "yearly" ? "tier-grid" : "tier-grid tier-grid-hidden"} data-period="yearly" hidden={period !== "yearly"}>
        {YEARLY.map((tier) => (
          <TierCard key={tier.product} tier={tier} t={t} salesOpen={salesOpen} />
        ))}
      </div>
      {/* The shared feature and the free-first status belong to every plan,
          so each is stated once for the whole grid, not once per card. */}
      <ul className="tier-points">
        <li>Full HTS snapshot search and duty breakdowns</li>
      </ul>
      {salesOpen ? null : (
        <p className="tier-cta tier-cta-soon">Plans are not open for purchase yet — once checkout opens, the prices and terms shown here apply. Nothing to buy and no card charged today.</p>
      )}
    </div>
  );
}
