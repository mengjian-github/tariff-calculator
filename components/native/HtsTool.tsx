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

// Normalize a query: strip dots/spaces from digit sequences for code matching.
function normalizeQuery(q: string): string {
  return q.trim().toLowerCase();
}

// Normalize an HTS code for comparison: remove dots and spaces.
function normalizeCode(code: string): string {
  return code.replace(/[.\s]/g, "");
}

// The real snapshot row for 8471.30.01.00, shown as the initial sample.
function getSampleRow(): LookupRow {
  const record = htsData.records.find((r) => normalizeCode(r.code) === "8471300100");
  if (!record) return { cells: ["—", "—", "—", "—", "—", "—"] };
  return { cells: [record.code, record.description, record.general, record.special, record.other, record.unit] };
}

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

  // Show the real sample row initially so visitors see a real result.
  const initialResult = useMemo<LookupResult>(
    () => ({
      columns: t.htsColumns.split("|"),
      rows: [getSampleRow()],
      lastCheckedAt: htsData.observedAt,
    }),
    [t.htsColumns],
  );

  async function run(): Promise<void> {
    const q = normalizeQuery(query);
    if (!q) {
      setResult(null);
      setError(t.htsErrorEmpty);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const out = await runCapability("hts-lookup", { query: q }, undefined, dataset);
      const tbl = out.table;
      if (!tbl) {
        throw new Error(out.message || t.htsErrorGeneric);
      }
      const rows = (tbl as unknown as LookupResult).rows;
      if (!rows || rows.length === 0) {
        setResult(null);
        setError(`No HTS codes match "${query}". Try a different number or word.`);
        return;
      }
      setResult(tbl as unknown as LookupResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.htsErrorGeneric);
    } finally {
      setBusy(false);
    }
  }

  const state = busy ? "working" : error ? "error" : result ? "success" : "idle";
  const displayResult = result ?? (state === "idle" ? initialResult : null);

  return (
    <div className="hts-frame" data-capability="hts-lookup" data-operation="dataset-query" data-jtbd-action="search" data-state={state}>
      <ToolFrame
        id="hts-tool"
        label={t.htsSearchLabel}
        state={state}
        error={error ? "hts_no_match" : undefined}
        result={
          displayResult ? (
            <div data-testid="hts-result" data-tool-output="hts-lookup">
              <p className="tt-result-lead">
                {state === "idle"
                  ? "Sample result — search to find more codes."
                  : displayResult.rows.length === 1
                    ? t.htsResultOne
                    : `${displayResult.rows.length} ${t.htsResultMany}`}
              </p>
              <figure className="ss-table-figure">
                <div className="ss-scroll">
                  <table className="ss-table">
                    <caption className="ss-sr">{t.htsResultLabel}</caption>
                    <thead>
                      <tr>
                        {displayResult.columns.map((column, index) => (
                          <th key={index} scope="col">{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {displayResult.rows.slice(0, 40).map((row, index) => (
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
                {displayResult.rows.length > 40 ? (
                  <figcaption className="ss-smallprint">{t.htsResultTruncated}</figcaption>
                ) : null}
                {displayResult.lastCheckedAt ? (
                  <figcaption className="ss-smallprint">
                    {t.htsSnapshot}{" "}
                    <time dateTime={displayResult.lastCheckedAt}>{displayResult.lastCheckedAt}</time>.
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
              type="search"
              inputMode="search"
              autoComplete="off"
              placeholder={t.htsPlaceholder}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setError(null); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void run();
                }
              }}
              aria-describedby="hts-hint"
            />
            <PrimaryAction data-jtbd-action="search" disabled={busy} onClick={() => void run()} aria-busy={busy}>
              {busy ? t.htsSearching : t.htsSearch}
            </PrimaryAction>
          </div>
          <p className="ss-field-hint" id="hts-hint">{t.htsHint}</p>
          {error ? <p className="ss-error">{error}</p> : null}
        </div>
      </ToolFrame>
    </div>
  );
}
