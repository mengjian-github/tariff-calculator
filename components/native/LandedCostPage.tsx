import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { Faq, HeroTool, inline } from "../Layout";
import { ContentSections } from "../site/ContentSections";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { DutyTool } from "./DutyTool";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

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

        <ContentSections sections={content.sections as PageContent["sections"]} />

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
