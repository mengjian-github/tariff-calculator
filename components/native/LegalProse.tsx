import type { PageContent, SiteConfig } from "@/lib/content";
import { uiStringsFor, type UiStrings } from "@/lib/ui-strings";
import { inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import "@/app/site.css";

type Item = NonNullable<PageContent["sections"][number]["items"]>[number];

function Section({ title, body, items }: { title: string; body?: string; items?: Item[] }) {
  return (
    <section className="legal-section">
      <h2>{title}</h2>
      {body ? <p>{inline(body)}</p> : null}
      {items?.length ? (
        <ul>
          {items.map((item, i) => (
            <li key={i}>
              {item.title ? <strong>{inline(item.title)}</strong> : null}
              {item.title ? " — " : null}
              <span>{inline(item.body ?? "")}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * A legal page: the document is the page. Header, the document's title and
 * its sections in the approved order, then the chrome's footer.
 */
export default function LegalProse({
  content,
  config,
  className,
}: {
  content: PageContent;
  config: SiteConfig;
  className?: string;
}) {
  const t: UiStrings = uiStringsFor(config.language ?? "en");
  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className={`page-legal ${className ?? ""}`}>
        <article className="ss-container legal-body">
          <h1>{content.h1}</h1>
          <p className="legal-updated">{inline(content.heroText)}</p>
          {content.sections.map((section) => (
            <Section key={section.id} title={section.title} body={section.body} items={section.items} />
          ))}
        </article>
      </main>
      <SiteFooter t={t} />
    </>
  );
}
