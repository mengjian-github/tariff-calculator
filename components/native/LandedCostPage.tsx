import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import type { ReactNode } from "react";
import { Faq, HeroTool, inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { DutyTool } from "./DutyTool";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

/** Approved prose with markdown links and **bold** phrases rendered as strong. */
function prose(text: string): ReactNode {
  const parts = text.split("**");
  if (parts.length === 1) return inline(text);
  return parts.map((part, index) =>
    index % 2 === 1 ? <strong key={index}>{inline(part)}</strong> : <span key={index}>{inline(part)}</span>,
  );
}

/**
 * The landed-cost calculator page: a variant of the main calculator set for
 * one job — itemize every cost layer into a total and a per-unit landed cost,
 * with duty separated from fees and a two-supplier comparison. The approved
 * copy carries the explanation; the tool is the site's existing DutyTool,
 * unchanged.
 */
export default function LandedCostPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const primaryCta = content.ctas?.find((c) => c.primary);

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-landed-cost-calculator">
        <HeroTool id="tool" title={content.h1} intro={content.heroText} className="home-hero">
          <DutyTool t={t} language={config.language} />
        </HeroTool>

        {(content.sections as NonNullable<PageContent["sections"]>)
          .map((section) => (section.id === "tool" ? { ...section, id: "tool-explained" } : section))
          .map((section) => (
          <section key={section.id} className="ss-section" id={section.id}>
            <h2>{section.title}</h2>
            {section.body ? <p>{prose(section.body)}</p> : null}
            {section.steps?.length ? (
              <ol className="step-list">
                {section.steps.map((step, index) => (
                  <li key={index} className="step-list-item">
                    <h3>{step.title}</h3>
                    <p>{prose(step.body)}</p>
                  </li>
                ))}
              </ol>
            ) : null}
            {section.items?.length ? (
              <ul className="point-list">
                {section.items.map((item, index) => (
                  <li key={index} className="point-list-item">
                    {item.title ? <h3>{item.title}</h3> : null}
                    {item.body ? <p>{prose(item.body)}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {section.table ? (
              <figure className="ss-table-figure">
                <div className="ss-scroll">
                  <table className="ss-table">
                    <caption>{section.table.caption}</caption>
                    <thead>
                      <tr>
                        {section.table.columns.map((column, index) => (
                          <th key={index} scope="col">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.cells.map((cell, cellIndex) => (
                            <td key={cellIndex}>{prose(cell)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {section.table.lastCheckedAt ? (
                  <figcaption className="ss-smallprint">
                    Checked against the official schedule on{" "}
                    <time dateTime={section.table.lastCheckedAt}>{section.table.lastCheckedAt}</time>.
                  </figcaption>
                ) : null}
              </figure>
            ) : null}
          </section>
        ))}

        {content.faq?.length ? (
          <section className="ss-section" id="faq">
            <h2>{t.faqTitle}</h2>
            <Faq
              items={content.faq.map((entry, index) => ({
                key: String(index),
                question: entry.question,
                answer: prose(entry.answer),
              }))}
            />
          </section>
        ) : null}

        <div className="ss-endtool">
          <p className="ss-endtool-line">Enter your shipment above and read its per-unit landed cost.</p>
          <a className="ss-primary ss-endtool-link" href={primaryCta?.href ?? "#tool"}>
            {primaryCta?.label ?? "Calculate landed cost per unit"}
          </a>
        </div>
      </main>
      <SiteFooter t={t} />
    </>
  );
}

export type { PageContent, SiteConfig };
