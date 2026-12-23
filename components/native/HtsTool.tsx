"use client";

// The HTS lookup: type a number or a word, search the 22k-line snapshot the
// site ships, and get matching tariff lines with their rates in place.
import "./tariff-tools.css";
import { useMemo, useRef, useState } from "react";

import { runCapability } from "@/lib/capabilities";
import { data as htsData } from "@/lib/datasets/hts-rates";
import { track } from "@/lib/shipsite-events";
import type { UiStrings } from "@/lib/ui-strings";
import { PrimaryAction, ToolFrame } from "../Layout";
import { markToolUsedOnce } from "@/lib/tool-usage";

type LookupRow = {
  cells: string[];
};

type LookupResult = {
  total?: number;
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

  const sample = useMemo(() => dataset.rows.find(row => row.cells[0].replace(/[. ]/g, "") === "8471300100")
    ?? dataset.rows.find(row => /^\d{10}$/.test(row.cells[0].replace(/[. ]/g, "")) && row.cells[2]), [dataset]);
  const link = (code: string) => "/#hts=" + encodeURIComponent(code.replace(/[. ]/g, ""));

  // Conversion step 1 (measurement): each real lookup attempt reports one
  // usage event, deduped by the submitted query so a repeat press does not
  // double-count, with completion keyed to the same attempt.
  const lastAttemptRef = useRef<string | null>(null);

  async function run(): Promise<void> {
    if (busy) return;
    setResult(null);
    setError(null);
    const q = query.trim();
    if (!q) {
      setError(t.htsErrorEmpty);
      return;
    }
    const attempt = q;
    const firstTry = lastAttemptRef.current !== attempt;
    if (firstTry) lastAttemptRef.current = attempt;
    if (firstTry) track("task_start", { tool: "hts-lookup" });
    setBusy(true);
    setError(null);
    try {
      if (q.length < 2) throw new Error(t.htsMissing);
      const code = /^[\d. ]+$/.test(q) ? q.replace(/[. ]/g, "") : null;
      if (code !== null && !/^\d{2,10}$/.test(code)) throw new Error(t.htsEmpty);
      const source = code ? { ...dataset, rows: dataset.rows.filter(row => row.cells[0].replace(/[. ]/g, "").startsWith(code)) } : dataset;
      const out = await runCapability("hts-lookup", { query: code ? "" : q }, undefined, source);
      const tbl = out.table;
      if (!tbl || !tbl.rows.length) {
        throw new Error(t.htsEmpty);
      }
      setResult(tbl as unknown as LookupResult);
      if (firstTry) track("task_complete", { tool: "hts-lookup" });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.htsErrorGeneric);
      if (firstTry) track("task_error", { tool: "hts-lookup" });
    } finally {
      setBusy(false);
    }
  }

  const state = busy ? "working" : error ? "error" : result ? "ready" : "idle";

  return (
    <div className="hts-frame" data-capability="hts-lookup" data-operation="dataset-query" data-state={state}
      onClickCapture={(event) => {
        const button = (event.target as HTMLElement).closest("button");
        if (button && !button.disabled) markToolUsedOnce(event.currentTarget as Element);
      }}>
    <ToolFrame
      id="hts-tool"
      label={t.htsSearchLabel}
      state={state}
      error={error ? "hts_no_match" : undefined}
      result={
        result ? (
          <div aria-live="polite" data-testid="hts-result" data-tool-output="hts-lookup">
            <p className="tt-result-lead">
              {(result.total ?? result.rows.length) === 1
                ? t.htsResultOne
                : `${(result.total ?? result.rows.length)} ${t.htsResultMany}`}
            </p>
            <p className="ss-field-hint">{t.htsReturn}</p>
            <figure className="ss-table-figure" style={{ marginInline: 0, maxWidth: "100%", minWidth: 0 }}>
              <div className="ss-scroll" style={{ maxWidth: "100%", overflowX: "auto" }} tabIndex={0} role="region" aria-label={t.htsResultLabel}>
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
                    {result.rows.map((row, index) => (
                      <tr key={index}>
                        {row.cells.map((cell, cellIndex) => (
                          <td data-label={result.columns[cellIndex]} key={cellIndex} className={cellIndex === 0 ? "tt-code-cell" : undefined}>
                            {cellIndex === 0 && cell ? (
                              <a className="tt-pick" href={link(cell)}>{cell}</a>
                            ) : cell || "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(result.total ?? result.rows.length) > result.rows.length ? (
                <figcaption className="ss-smallprint">{t.htsResultTruncated}</figcaption>
              ) : null}
              {result.lastCheckedAt ? (
                <figcaption className="ss-smallprint">
                  {t.htsSnapshot}{" "}
                  <time dateTime={result.lastCheckedAt}>{result.lastCheckedAt}</time>.{" "}
                  <a href="https://hts.usitc.gov/" target="_blank" rel="noopener noreferrer">{t.htsSource}</a>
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
            type="search" disabled={busy}
            inputMode="search"
            autoComplete="off"
            placeholder={t.htsPlaceholder}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setResult(null); setError(null); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void run();
              }
            }}
            aria-describedby="hts-hint"
          />
          <PrimaryAction data-jtbd-action="search" disabled={busy} type="button" onClick={() => void run()} aria-busy={busy}>{busy ? t.htsSearching : t.htsSearch}</PrimaryAction>
        </div>
        {state === "ready" && result ? (
          <div data-testid="hts-lookup-result" data-tool-output="hts-lookup">
            <h3 className="tt-result-head">{result.cells[1]}</h3>
            <p>{dataset.columns[2]} · {result.cells[2]}</p>
            <p><a href={link(result.cells[0])}>{result.cells[0]}</a> · {result.snapshot}</p>
          </div>
        ) : null}
        <p className="ss-field-hint" id="hts-hint">{t.htsHint}</p>
        {error ? <p className="ss-error" role="alert">{error}</p> : null}
      </div>
      {state === "idle" && !query.trim() && sample ? (
        <aside className="tt-example" data-tool-output="hts-lookup" data-state="empty">
          <p className="ss-field-hint">{t.htsExample}</p>
          <ul><li>
            <a href={link(sample.cells[0])} className="tt-pick">{sample.cells[0]}</a>
            <span>{sample.cells[1]}</span>
            <span>{dataset.columns[2]} · {sample.cells[2]}</span>
          </li></ul>
        </aside>
      ) : null}
    </ToolFrame>
    </div>
  );
}
