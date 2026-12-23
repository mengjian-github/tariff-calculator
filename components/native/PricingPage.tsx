import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { Faq, inline } from "../Layout";
import { ReviewInvite } from "../ReviewInvite";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { PricingTiers } from "./PricingTiers";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

/**
 * The pricing page: a conventional, scannable pricing page — tiers side by
 * side under a monthly/yearly toggle, the comparison table, then the FAQ.
 */
export default function PricingPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const sample = content.sections.find((s) => s.id === "sample");
  const compare = content.sections.find((s) => s.id === "compare");
  const trust = content.sections.find((s) => s.id === "trust");

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-pricing">
        <header className="page-legal-head">
          <h1 className={(content as { titleClass?: string }).titleClass}>{content.h1}</h1>
          {content.heroText ? <p className="page-lede">{inline(content.heroText)}</p> : null}
        </header>

        <section className="ss-section ss-section-band" id="plans">
          <h2>{content.sections.find((s) => s.id === "plans")?.title ?? t.pricingPlansTitle}</h2>
          <p>{inline(content.sections.find((s) => s.id === "plans")?.body ?? "")}</p>
          <PricingTiers t={t} />
        </section>

        {sample ? (
          <section className="ss-section" id={sample.id}>
            <h2>{sample.title}</h2>
            {sample.body ? <p>{inline(sample.body)}</p> : null}
            {sample.table ? (
              <figure className="ss-table-figure">
                <div className="ss-scroll">
                  <table className="ss-table">
                    <caption>{sample.table.caption}</caption>
                    <thead>
                      <tr>
                        {sample.table.columns.map((column, index) => (
                          <th key={index} scope="col">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sample.table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.cells.map((cell, cellIndex) => (
                            <td key={cellIndex}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </figure>
            ) : null}
            <figure className="ss-csv-figure">
              <figcaption>{(sample as { csvLabel?: string }).csvLabel}</figcaption>
              <pre className="ss-csv-block">
                <code>{(sample as { csv?: string }).csv}</code>
              </pre>
              <p className="ss-csv-note">{(sample as { csvNote?: string }).csvNote}</p>
            </figure>
          </section>
        ) : null}

        {compare ? (
          <section className="ss-section" id={compare.id}>
            <h2>{compare.title}</h2>
            {compare.body ? <p>{inline(compare.body)}</p> : null}
            {compare.table ? (
              <figure className="ss-table-figure">
                <div className="ss-scroll">
                  <table className="ss-table">
                    <caption>{compare.table.caption}</caption>
                    <thead>
                      <tr>
                        {compare.table.columns.map((column, index) => (
                          <th key={index} scope="col">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {compare.table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.cells.map((cell, cellIndex) => (
                            <td key={cellIndex}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </figure>
            ) : null}
          </section>
        ) : null}

        {trust ? (
          <section className="ss-section" id={trust.id}>
            <h2>{trust.title}</h2>
            {trust.body ? <p>{inline(trust.body)}</p> : null}
          </section>
        ) : null}

        {content.faq?.length ? (
          <section className="ss-section" id="faq">
            <h2>{t.faqTitle}</h2>
            <Faq
              items={content.faq.map((entry, index) => ({
                key: String(index),
                question: entry.question,
                answer: inline(entry.answer),
              }))}
            />
            <ReviewInvite mode="plan" id="feedback" title={t.feedbackTitle} />
            <p>{content.faqNote}</p>
          </section>
        ) : null}
      </main>
      <SiteFooter t={t} />
    </>
  );
}

export type { SiteConfig };
