// Shared renderer for the approved content sections: items, steps and tables
// in the order the content file gives them. Pages that need a different
// composition map the sections themselves; this one carries the plain parts.
import { inline } from "../Layout";
import type { PageContent } from "@/lib/content";

type Section = NonNullable<PageContent["sections"]>[number];

export function ContentSections({ sections }: { sections: readonly Section[] }) {
  return (
    <>
      {sections.map((section) => (
        <section key={section.id} className="ss-section" id={section.id}>
          <h2>{section.title}</h2>
          {section.body ? <p>{inline(section.body)}</p> : null}
          {section.steps?.length ? (
            <ol className="step-list">
              {section.steps.map((step, index) => (
                <li key={index} className="step-list-item">
                  <h3>{step.title.replace(/^\d+\.\s*/, "")}</h3>
                  <p>{inline(step.body)}</p>
                </li>
              ))}
            </ol>
          ) : null}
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
                          <td key={cellIndex}>{cell}</td>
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
    </>
  );
}
