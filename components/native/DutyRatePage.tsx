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
 * The HTS code duty-rate page: a preset variant of the main calculator set
 * for one job — enter a code and an entry date, read the rate line. The
 * approved copy carries the explanation; the tool itself is the site's
 * existing DutyTool, unchanged.
 */
export default function DutyRatePage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const primaryCta = content.ctas?.find((c) => c.primary);

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-hts">
        <HeroTool id="tool" title={content.h1} intro={content.heroText} className="home-hero">
          <DutyTool t={t} />
        </HeroTool>

        <ContentSections
          sections={(content.sections as PageContent["sections"]).map((section) =>
            section.id === "tool" ? { ...section, id: "tool-explained" } : section,
          )}
        />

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

        <section className="ss-section ss-related" aria-label="Related pages">
          <p>
            Have the rate? The <a href="/landed-cost-calculator/">landed cost calculator</a> adds freight, insurance and fees to it and shows the total cost per unit — and the <a href="/import-duty-calculation/">import duty calculation guide</a> walks through each layer of the math.
          </p>
        </section>

        <div className="ss-endtool">
          <p className="ss-endtool-line">Enter your code above and read its rate line.</p>
          <a className="ss-primary ss-endtool-link" href={primaryCta?.href ?? "#tool"}>
            {primaryCta?.label ?? "Look up the rate for your code"}
          </a>
        </div>
      </main>
      <SiteFooter t={t} />
    </>
  );
}

export type { PageContent, SiteConfig };
