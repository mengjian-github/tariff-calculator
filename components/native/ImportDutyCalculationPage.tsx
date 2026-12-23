import { Closing, inline } from "../Layout";
import { ContentSections } from "../site/ContentSections";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "@/lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

/**
 * The import duty calculation guide: the formula, customs value, MFN rate,
 * MPF/HMF caps and the additional duty layers, rendered from the approved
 * copy. No tool of its own — it points at the calculator and at the duty
 * rate and HTS lookup pages that explain each step.
 */
export default function ImportDutyCalculationPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const ctas = content.ctas ?? [];
  const primary = ctas.find((cta) => cta.primary) ?? ctas[0];
  const secondary = ctas.find((cta) => cta !== primary);

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-import-duty-calculation">
        <section className="ss-hero ss-lines">
          <div className="ss-hero-head">
            <h1>{content.h1}</h1>
          </div>
          {content.heroText ? (
            <div className="ss-hero-intro">
              <p>{inline(content.heroText)}</p>
            </div>
          ) : null}
        </section>

        <ContentSections sections={content.sections} />

        {primary ? (
          <Closing
            id="run"
            title={primary.label}
            action={
              <>
                <a className="ss-primary" href={primary.href}>
                  {primary.label}
                </a>
                {secondary ? (
                  <a className="ss-secondary" href={secondary.href}>
                    {secondary.label}
                  </a>
                ) : null}
              </>
            }
          />
        ) : null}
      </main>
      <SiteFooter t={t} />
    </>
  );
}
