import type { PageContent } from "@/lib/content";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { inline } from "../Layout";
import { ContentSections } from "../site/ContentSections";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { ContactForm } from "./ContactForm";
import type { NativeRouteProps } from "./registry";
import "@/app/site.css";

/**
 * The contact page: the way to reach us lands first — a working form backed by
 * the site's own Worker and database; the rest of the page explains when to
 * write and what to include.
 */
export default function ContactPage({ content, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  const form = content.sections.find((s) => s.id === "form");
  const rest = content.sections.filter((s) => s.id !== "form");

  return (
    <>
      <SiteHeader t={t} />
      <main id="main" className="page-contact">
        <header className="page-legal-head">
          <h1>{content.h1}</h1>
          {content.heroText ? <p className="page-lede">{inline(content.heroText)}</p> : null}
        </header>

        <section className="ss-section ss-section-band" id="form">
          <div className="contact-grid">
            <div className="contact-form-col">
              <h2>{form?.title ?? t.contactFormTitle}</h2>
              {form?.body ? <p>{inline(form.body)}</p> : null}
              <ContactForm t={t} />
            </div>
            <aside className="contact-aside">
              {rest.map((section) => (
                <div key={section.id} className="contact-aside-item">
                  <h2>{section.title}</h2>
                  {section.body ? <p>{inline(section.body)}</p> : null}
                  {section.items?.length ? (
                    <ul className="point-list">
                      {section.items.map((item, index) => (
                        <li key={index} className="point-list-item">
                          {item.title ? <h3>{item.title}</h3> : null}
                          {item.body ? <p>{inline(item.body)}</p> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </aside>
          </div>
        </section>

        {content.faq?.length ? (
          <section className="ss-section" id="faq">
            <h2>{t.faqTitle}</h2>
            {content.faq.map((entry, index) => (
              <div key={index} className="contact-faq-item">
                <h3>{entry.question}</h3>
                <p>{inline(entry.answer)}</p>
              </div>
            ))}
          </section>
        ) : null}
      </main>
      <SiteFooter t={t} />
    </>
  );
}

export type { PageContent, SiteConfig };
