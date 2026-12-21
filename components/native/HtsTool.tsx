"use client";

// The HTS lookup: type a number or a word, search the 22k-line snapshot the
// site ships, and get matching tariff lines with their rates in place.
import { useMemo, useState } from "react";

import { runCapability } from "@/lib/capabilities";
import { data as htsData } from "@/lib/datasets/hts-rates";
import type { UiStrings } from "@/lib/ui-strings";
import { PrimaryAction, ToolFrame } from "../Layout";

type LookupRow = {
  cells: string[];
};

type LookupResult = {
  columns: string[];
  rows: LookupRow[];
  lastCheckedAt?: string;
};

export function HtsTool({ t }: { t: UiStrings }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dataset = useMemo(
    () => ({
      columns: t.htsColumns.split("|"),
      lastCheckedAt: htsData.observedAt,
      rows: htsData.records.map((r) => ({
        cells: [r.code, r.description, r.general, r.special, r.other, r.unit],
      })),
    }),
    [t.htsColumns],
  );

  async function run(): Promise<void> {
    const q = query.trim();
    if (!q) {
      setError(t.htsErrorEmpty);
      return;
    }
    void q;
    setBusy(true);
    setError(null);
    try {
      const out = await runCapability("hts-lookup", { query: q }, undefined, dataset);
      const tbl = out.table;
      if (!tbl) {
        throw new Error(out.message || t.htsErrorGeneric);
      }
      setResult(tbl as unknown as LookupResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.htsErrorGeneric);
    } finally {
      setBusy(false);
    }
  }

  const state = busy ? "working" : error ? "error" : result ? "success" : "idle";

  return (
    <div className="hts-frame" data-capability="hts-lookup" data-operation="search" data-state={state}>
    <ToolFrame
      id="hts-tool"
      label={t.htsSearchLabel}
      state={state}
      error={error ? "hts_no_match" : undefined}
      result={
        result ? (
          <div data-testid="hts-result" data-tool-output="hts-lookup">
            <p className="tt-result-lead">
              {result.rows.length === 1
                ? t.htsResultOne
                : `${result.rows.length} ${t.htsResultMany}`}
            </p>
            <figure className="ss-table-figure">
              <div className="ss-scroll">
                <table className="ss-table">
                  <caption className="ss-sr">{t.htsResultLabel}</caption>
                  <thead>
                    <tr>
                      {result.columns.map((column, index) => (
                        <th key={index} scope="col">{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.slice(0, 40).map((row, index) => (
                      <tr key={index}>
                        {row.cells.map((cell, cellIndex) => (
                          <td key={cellIndex} className={cellIndex === 0 ? "tt-code-cell" : undefined}>
                            {cell || "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {result.rows.length > 40 ? (
                <figcaption className="ss-smallprint">{t.htsResultTruncated}</figcaption>
              ) : null}
              {result.lastCheckedAt ? (
                <figcaption className="ss-smallprint">
                  {t.htsSnapshot}{" "}
                  <time dateTime={result.lastCheckedAt}>{result.lastCheckedAt}</time>.
                </figcaption>
              ) : null}
            </figure>
          </div>
        ) : null
      }
    >
      <div className="hts-search">
        <label className="ss-label" htmlFor="hts-query">{t.htsFieldLabel}</label>
        <div className="hts-search-row">
          <input
            id="hts-query"
            name="query"
            type="text"
            inputMode="search"
            autoComplete="off"
            placeholder={t.htsPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void run();
              }
            }}
            aria-describedby="hts-hint"
          />
          <PrimaryAction data-jtbd-action="search" disabled={busy || !query.trim()} hint={!query.trim() ? t.htsNotReady : undefined} onClick={() => void run()} aria-busy={busy}>{busy ? t.htsSearching : t.htsSearch}</PrimaryAction>
        </div>
        <p className="ss-field-hint" id="hts-hint">{t.htsHint}</p>
        {error ? <p className="ss-error">{error}</p> : null}
      </div>
    </ToolFrame>
    </div>
  );
}
