import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { HeroTool, Section, Faq, inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { DutyTool } from "./DutyTool";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

/**
 * The home page: the working calculator is the first screen; the approved
 * sections below it explain the estimate once, in the order they answer the
 * visitor's questions, and the page ends back at the tool.
 */
export default function HomePage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const find = (id: string) => content.sections.find((s) => s.id === id);
  const tool = find("tool");
  const how = find("how-it-works");
  const limits = find("limitations");
  const primaryCta = content.ctas?.find((c) => c.primary);

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-home">
        <HeroTool id="tool" title={content.h1} intro={content.heroText} className="home-hero">
          <DutyTool t={t} />
        </HeroTool>

        {tool?.items?.length ? (
          <Section id="tool-features" title={tool.title} lead={tool.body} className="ss-section-band">
            {tool.items?.length ? (
              <ul className="point-list">
                {tool.items.map((item, index) => (
                  <li key={index} className="point-list-item">
                    {item.title ? <h3>{item.title}</h3> : null}
                    {item.body ? <p>{inline(item.body)}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {tool.table ? (
              <figure className="ss-table-figure">
                <div className="ss-scroll">
                  <table className="ss-table">
                    <caption>{tool.table.caption}</caption>
                    <thead>
                      <tr>
                        {tool.table.columns.map((column, index) => (
                          <th key={index} scope="col">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tool.table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.cells.map((cell, cellIndex) => (
                            <td key={cellIndex}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {tool.table.lastCheckedAt ? (
                  <figcaption className="ss-smallprint">
                    Checked against the official schedule on{" "}
                    <time dateTime={tool.table.lastCheckedAt}>{tool.table.lastCheckedAt}</time>.
                  </figcaption>
                ) : null}
              </figure>
            ) : null}
          </Section>
        ) : null}

        {how ? (
          <Section
            id={how.id}
            title={how.title}
            lead={how.body}
            aside={
              <figure className="ss-table-figure">
                <table className="ss-table">
                  <caption>{tool?.table?.caption ?? "Estimated landed cost, line by line"}</caption>
                  <tbody>
                    {(tool?.table?.rows ?? []).map((row) => (
                      <tr key={row.cells[0]}>
                        <th scope="row">{row.cells[0]}</th>
                        <td>{row.cells[row.cells.length - 1]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <figcaption className="ss-smallprint">The estimator's own rows, drawn from the table above.</figcaption>
              </figure>
            }
          >
            {how.steps?.length ? (
              <ol className="step-list">
                {how.steps.map((step, index) => (
                  <li key={index} className="step-list-item">
                    <h3>{step.title}</h3>
                    <p>{inline(step.body)}</p>
                  </li>
                ))}
              </ol>
            ) : null}
          </Section>
        ) : null}

        {limits ? (
          <Section id={limits.id} title={limits.title} lead={limits.body} className="ss-section-band">
            {limits.items?.length ? (
              <ul className="point-list">
                {limits.items.map((item, index) => (
                  <li key={index} className="point-list-item">
                    {item.title ? <h3>{item.title}</h3> : null}
                    {item.body ? <p>{inline(item.body)}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
        ) : null}

        {content.faq?.length ? (
          <Section id="faq" title={t.faqTitle}>
            <Faq
              items={content.faq.map((entry, index) => ({
                key: String(index),
                question: entry.question,
                answer: inline(entry.answer),
              }))}
            />
          </Section>
        ) : null}

        <div className="ss-endtool">
          <p className="ss-endtool-line">{t.dutyResultLead ?? ""}</p>
          <a className="ss-primary ss-endtool-link" href="#tool">
            {primaryCta?.label ?? t.dutyCalculate}
          </a>
        </div>
      </main>
      <SiteFooter t={t} />
    </>
  );
}
