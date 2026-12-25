import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { Faq, HeroTool, inline } from "../Layout";
import { ContentSections } from "../site/ContentSections";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { HtsTool } from "./HtsTool";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

/**
 * The HTS lookup page: the search box is the first screen; the approved
 * sections below explain how to search the schedule and end back at the tool.
 */
export default function HtsPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const rest = content.sections.filter((s) => s.id !== "tool");
  const primaryCta = content.ctas?.find((c) => c.primary);

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-hts">
        <HeroTool id="tool" title={content.h1} intro={t.htsIntro} className="home-hero">
          <HtsTool t={t} />
        </HeroTool>

        <ContentSections sections={rest as PageContent["sections"]} />

        <section className="ss-section ss-related" aria-label="Related pages">
          <p>
            Found the code? <a href="/hts-code-duty-rate/">Look up its duty rate</a> — the calculator on that page shows the rate line with its snapshot version and source — or take it to the <a href="/landed-cost-calculator/">landed cost calculator</a> to see the duty, fees and freight itemized into a total cost per unit.
          </p>
        </section>

        {content.faq?.length ? (
          <section className="ss-section" id="faq">
            <h2>{t.faqTitle}</h2>
            <Faq
              items={content.faq.map((entry, index) => ({
                key: String(index),
                question: entry.question,
                answer: inline(entry.question === "How current is this lookup" ? t.htsDates
                  : entry.question === "Where do I enter this code" ? t.htsReturn : entry.answer),
              }))}
            />
          </section>
        ) : null}

        <div className="ss-endtool">
          <p className="ss-endtool-line">{t.htsEndLine}</p>
          <a className="ss-primary ss-endtool-link" href="#tool">
            {primaryCta?.label ?? t.htsSearch}
          </a>
        </div>
      </main>
      <SiteFooter t={t} />
    </>
  );
}

export type { PageContent, SiteConfig };
