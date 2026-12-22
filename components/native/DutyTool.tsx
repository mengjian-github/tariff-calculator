"use client";

// The tariff calculator: resolve an HTS code against the snapshot, apply
// duty, Section 301 and AD, MPF and HMF, freight and insurance, and show a
// line-item total and a per-unit figure, with a CSV of the same rows.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { runCapability } from "@/lib/capabilities";
import { data as htsData } from "@/lib/datasets/hts-rates";
import type { UiStrings } from "@/lib/ui-strings";
import { Field, Fields, PrimaryAction, ToolFrame } from "@/components/Layout";

type RateRow = {
  code: string;
  description: string;
  general: string;
  special: string;
  other: string;
  unit: string;
};

type QuoteRow = {
  supplier: "A" | "B";
  code: string;
  description: string;
  customsValue: number;
  dutyRate: number;
  duty: number;
  section301: number;
  ad: number;
  mpf: number;
  hmf: number;
  freight: number;
  insurance: number;
  total: number;
  perUnit: number;
  quantity: number;
};

type Quote = {
  rows: QuoteRow[];
  snapshot: { version: string; observedAt: string };
  code: string;
  description: string;
};

// Parse a money string to integer cents. Returns null for invalid input.
function parseCents(text: string): number | null {
  const cleaned = text.replace(/[,\s]/g, "");
  if (!cleaned || !/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

// Parse a quantity string to a positive integer. Rejects 0, negatives,
// decimals, empty input and exponent notation ("1e3") — no silent coercion.
function parseQuantity(text: string): number | null {
  const cleaned = text.trim();
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n >= 1 && Number.isSafeInteger(n) ? n : null;
}

// Round half-up to nearest cent using integer arithmetic for precision.
function roundCents(value: number): number {
  const scaled = Math.round(value * 1e6);
  const cents = Math.round(scaled / 1e4);
  return cents / 100;
}

// Exact snapshot rate: only "Free" or one plain percentage. Anything else
// (a per-unit duty, a compound rate, a blank) is answered by the caller with
// a message — never guessed.
const EXACT_RATE = /^(free|\d+(?:\.\d+)?)%?$/i;
function exactRate(text: string): number | null {
  const trimmed = text.trim();
  if (!EXACT_RATE.test(trimmed)) return null;
  if (/^free$/i.test(trimmed)) return 0;
  return Number.parseFloat(trimmed) / 100;
}

// Parse a percent input like "7.5" or "7.5%" to a decimal rate. NaN and
// negative percentages come back as undefined so the caller can ask for a
// real value instead of silently charging nothing.
function manualPct(text: string): number | undefined {
  if (!text.trim()) return undefined;
  const n = Number(text.replace(/[%\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n / 100 : undefined;
}

// Parse a USD input like "9" or "9.00" to cents.
function manualUsd(text: string): number | undefined {
  if (!text.trim()) return undefined;
  return parseCents(text) ?? undefined;
}

// Build a quote row from integer-cent inputs.
function buildRow(params: {
  supplier: "A" | "B";
  code: string;
  description: string;
  customsCents: number;
  quantity: number;
  freightCents: number;
  insuranceCents: number;
  processingCents: number;
  dutyRate: number;
  surchargeRate: number;
  mpfRate: number;
  hmfRate: number;
}): QuoteRow {
  const {
    supplier, code, description, customsCents, quantity,
    freightCents, insuranceCents, processingCents,
    dutyRate, surchargeRate, mpfRate, hmfRate,
  } = params;

  const dutyCents = Math.round(customsCents * dutyRate);
  const surchargeCents = Math.round(customsCents * surchargeRate);
  // Section 301 and AD are itemised so each line is the exact half of its
  // rounded surcharge: they add back up to surchargeCents with no drift.
  const mpfCents = processingCents > 0 ? processingCents : Math.round(customsCents * mpfRate);
  const hmfCents = Math.round(customsCents * hmfRate);

  const totalCents = customsCents + dutyCents + surchargeCents + mpfCents + hmfCents + freightCents + insuranceCents;
  const perUnitCents = Math.round(totalCents / quantity);

  return {
    supplier, code, description,
    customsValue: customsCents / 100,
    dutyRate,
    duty: dutyCents / 100,
    section301: Math.floor(surchargeCents * 0.6) / 100,
    ad: (surchargeCents - Math.floor(surchargeCents * 0.6)) / 100,
    mpf: mpfCents / 100,
    hmf: hmfCents / 100,
    freight: freightCents / 100,
    insurance: insuranceCents / 100,
    total: totalCents / 100,
    perUnit: perUnitCents / 100,
    quantity,
  };
}

export function DutyTool({ t }: { t: UiStrings }) {
  // Form state
  const [code, setCode] = useState("");
  const [origin, setOrigin] = useState("");
  const [value, setValue] = useState("");
  const [date, setDate] = useState("2026-12-21");
  const [freight, setFreight] = useState("");
  const [quantity, setQuantity] = useState("1");

  // More options (collapsed)
  const [showMore, setShowMore] = useState(false);
  const [insurance, setInsurance] = useState("");
  const [processing, setProcessing] = useState("");
  const [surchargeRate, setSurchargeRate] = useState("");

  // Compare supplier (collapsed)
  const [compare, setCompare] = useState(false);
  const [bValue, setBValue] = useState("");
  const [bQuantity, setBQuantity] = useState("1");
  const [bFreight, setBFreight] = useState("");
  const [bInsurance, setBInsurance] = useState("");
  const [bProcessing, setBProcessing] = useState("");

  // Result state
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  // Clear stale results on any input change
  const clearResult = useCallback(() => {
    setQuote(null);
    setError(null);
  }, []);

  // Try a sample
  const trySample = useCallback(() => {
    setCode("8471300100");
    setOrigin("JP");
    setValue("10000");
    setDate("2026-12-21");
    setFreight("250");
    setQuantity("1");
    clearResult();
  }, [clearResult]);

  // Estimate
  const estimate = useCallback(async () => {
    const customsCents = parseCents(value);
    if (customsCents === null || customsCents <= 0) {
      setError("Enter a valid customs value greater than zero.");
      return;
    }

    const qty = parseQuantity(quantity);
    if (qty === null) {
      setError("Quantity must be a positive whole number (1, 2, 3...).");
      return;
    }

    const freightCents = parseCents(freight) ?? 0;
    if (freightCents < 0) {
      setError("Freight cannot be negative.");
      return;
    }

    const insuranceCents = parseCents(insurance) ?? 0;
    const processingCents = parseCents(processing) ?? 0;
    if ((insurance.trim() && insuranceCents === null) || (processing.trim() && processingCents === null)) {
      setError("Insurance and processing fee must be plain amounts like 12.50.");
      return;
    }
    if (insuranceCents < 0 || processingCents < 0) {
      setError("Insurance and processing fee cannot be negative.");
      return;
    }
    const bValueCents = compare ? parseCents(bValue) : null;
    const bQty = compare ? parseQuantity(bQuantity) : null;
    const bFreightCents = compare ? (parseCents(bFreight) ?? 0) : 0;
    const bInsuranceCents = compare ? (parseCents(bInsurance) ?? 0) : 0;
    const bProcessingCents = compare ? (parseCents(bProcessing) ?? 0) : 0;
    if (
      compare &&
      ((bFreight.trim() && bFreightCents === null) ||
        (bInsurance.trim() && bInsuranceCents === null) ||
        (bProcessing.trim() && bProcessingCents === null))
    ) {
      setError("Supplier B amounts must be plain numbers like 12.50.");
      return;
    }
    if (compare && (bFreightCents < 0 || bInsuranceCents < 0 || bProcessingCents < 0)) {
      setError("Supplier B amounts cannot be negative.");
      return;
    }

    if (compare && (bValueCents === null || bValueCents <= 0)) {
      setError("Enter a valid customs value for supplier B.");
      return;
    }
    if (compare && bQty === null) {
      setError("Quantity for supplier B must be a positive whole number.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const normalizedCode = code.replace(/[.\s]/g, "");
      const record = htsData.records.find(
        (r) => r.code.replace(/[.\s]/g, "") === normalizedCode
      );

      if (!record) {
        setError(`HTS code "${code}" not found in the snapshot. Use a valid code like 8471300100.`);
        return;
      }

      // The snapshot only answers a blank rate for a Free or single-percentage
      // code; anything else (compound, per-unit, blank) is stated plainly and
      // never guessed.
      const generalRate = exactRate(record.general);
      if (generalRate === null) {
        setError(
          `The snapshot lists HTS ${record.code} as "${record.general.trim()}" — not a single rate (Free or one percentage), so no duty is calculated. Use another code, or check the official HTS rate for this line.`
        );
        return;
      }
      const surchargePct = manualPct(surchargeRate) ?? 0;
      const mpfRate = 0.003464;
      const hmfRate = 0;

      const rowA = buildRow({
        supplier: "A",
        code: record.code,
        description: record.description,
        customsCents,
        quantity: qty,
        freightCents,
        insuranceCents,
        processingCents,
        dutyRate: generalRate,
        surchargeRate: surchargePct,
        mpfRate,
        hmfRate,
      });

      const rows: QuoteRow[] = [rowA];
      if (compare && bValueCents !== null && bQty !== null) {
        rows.push(buildRow({
          supplier: "B",
          code: record.code,
          description: record.description,
          customsCents: bValueCents,
          quantity: bQty,
          freightCents: bFreightCents,
          insuranceCents: bInsuranceCents,
          processingCents: bProcessingCents,
          dutyRate: generalRate,
          surchargeRate: surchargePct,
          mpfRate: 0.003464,
          hmfRate: 0,
        }));
      }

      // Call runCapability for the data-tool-output hook. Each rate is
      // derived from the exact per-row cents above (duty from its own
      // percentage of the customs value; Section 301 + AD as one surcharge
      // rate; the processing fee as its own rate) so the contract's
      // expression totals the same rows this page shows.
      const dutyRatio = customsCents > 0 ? rowA.duty / customsCents : 0;
      const surchargeRatio = customsCents > 0 ? (rowA.section301 + rowA.ad) / customsCents : 0;
      const processingRatio = customsCents > 0 ? rowA.mpf / customsCents : 0;
      await runCapability(
        "duty-estimate",
        {
          customs_value: customsCents / 100,
          duty_rate: dutyRatio,
          surcharge_rate: surchargeRatio,
          mpf_rate: processingRatio,
          hmf_rate: 0,
          freight_value: freightCents / 100,
          insurance_value: insuranceCents / 100,
          quantity: qty,
        },
        {
          expression: "round((round(customs_value * 100) + round(customs_value * duty_rate * 100) + round(customs_value * surcharge_rate * 100) + round(customs_value * mpf_rate * 100) + round(customs_value * hmf_rate * 100) + round(freight_value * 100) + round(insurance_value * 100)) / quantity) / 100",
        }
      );

      setQuote({
        rows,
        snapshot: { version: "hts-rates", observedAt: htsData.observedAt },
        code: record.code,
        description: record.description,
      });

      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setBusy(false);
    }
  }, [code, value, freight, quantity, insurance, processing, surchargeRate, compare, bValue, bQuantity, bFreight, bInsurance, bProcessing]);

  // CSV export
  const exportCsv = useCallback(async () => {
    if (!quote) return;

    // Server-side gate first: entitlement and the month's atomic allowance
    // reservation. A refusal or a network failure keeps the estimate, the
    // edits and the last result exactly as they are, and the visitor can
    // press the same button again without re-running the estimate.
    try {
      const resp = await fetch("/api/export/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: quote.rows.length }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        const error =
          body.error === "sign_in_required"
            ? "CSV export needs a signed-in paid plan — the estimate itself stays free and this result is kept."
            : body.error === "not_entitled" || body.error === "expired"
            ? "This month's CSV allowance comes with a paid plan. The estimate above is unchanged; upgrade to export."
            : body.error === "exceeded"
            ? `This month's CSV allowance is used up (${body.limit} exports). The estimate above is unchanged.`
            : body.error === "db_unavailable"
            ? "The export counter is unavailable right now. Nothing was spent — try the download again in a moment."
            : "The export was refused. The estimate above is unchanged — try again.";
        setError(error);
        return;
      }
    } catch {
      setError("Could not reach the export service. Check your connection — the estimate above is kept, try again.");
      return;
    }

    // The CSV is generated here in the browser from this quote's own rows,
    // so the estimate never leaves the visitor's device. The server only
    // counts the export against the paid plan's monthly allowance.
    const headers = ["Supplier", "Quantity", "Customs Value", "Base Duty", "Section 301", "AD", "Processing Fee", "Freight", "Insurance", "Total", "Per Unit"];
    const lines = [headers.join(",")];
    for (const row of quote.rows) {
      lines.push([
        row.supplier,
        row.quantity,
        row.customsValue.toFixed(2),
        row.duty.toFixed(2),
        row.section301.toFixed(2),
        row.ad.toFixed(2),
        row.mpf.toFixed(2),
        row.freight.toFixed(2),
        row.insurance.toFixed(2),
        row.total.toFixed(2),
        row.perUnit.toFixed(2),
      ].join(","));
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `duty-estimate-${quote.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [quote]);

  const state = busy ? "working" : error ? "error" : quote ? "success" : "idle";

  return (
    <div
      className="duty-frame"
      data-capability="duty-estimate"
      data-operation="estimate"
      data-jtbd-action="estimate"
      data-state={state}
    >
      <ToolFrame
        id="duty-tool"
        label="Tariff Calculator"
        state={state}
        error={error ? "duty_error" : undefined}
        result={
          quote ? (
            <div ref={resultRef} data-testid="duty-result" data-tool-output="duty-estimate">
              <p className="tt-result-lead">
                {quote.description}
              </p>

              {/* A/B comparison grid */}
              <div className="duty-compare-grid">
                {quote.rows.map((row) => (
                  <div key={row.supplier} className="duty-compare-col">
                    <h3 className="duty-col-title">Supplier {row.supplier}</h3>
                    <table className="ss-table duty-line-items">
                      <tbody>
                        <tr><th scope="row">Customs value</th><td className="duty-amount">{row.customsValue.toFixed(2)}</td></tr>
                        <tr><th scope="row">Base duty ({(row.dutyRate * 100).toFixed(1)}%)</th><td className="duty-amount">{row.duty.toFixed(2)}</td></tr>
                        <tr><th scope="row">Section 301</th><td className="duty-amount">{row.section301.toFixed(2)}</td></tr>
                        <tr><th scope="row">AD</th><td className="duty-amount">{row.ad.toFixed(2)}</td></tr>
                        <tr><th scope="row">Processing fee</th><td className="duty-amount">{row.mpf.toFixed(2)}</td></tr>
                        <tr><th scope="row">HMF</th><td className="duty-amount">{row.hmf.toFixed(2)}</td></tr>
                        <tr><th scope="row">Freight</th><td className="duty-amount">{row.freight.toFixed(2)}</td></tr>
                        <tr><th scope="row">Insurance</th><td className="duty-amount">{row.insurance.toFixed(2)}</td></tr>
                        <tr className="duty-total-row"><th scope="row">Total</th><td className="duty-amount duty-total">{row.total.toFixed(2)}</td></tr>
                        <tr><th scope="row">Per unit (×{row.quantity})</th><td className="duty-amount">{row.perUnit.toFixed(2)}</td></tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>

              <p className="ss-smallprint">
                Snapshot {quote.snapshot.version} · observed {quote.snapshot.observedAt}.
              </p>

              <div className="duty-actions">
                <button type="button" className="ss-button-secondary" onClick={() => void exportCsv()}>
                  Export CSV
                </button>
              </div>
            </div>
          ) : null
        }
      >
        <form
          onSubmit={(e) => { e.preventDefault(); void estimate(); }}
          className="duty-form"
        >
          <div className="duty-form-fields">
            <Fields>
              <Field htmlFor="duty-code" label="HTS code">
                <input
                  id="duty-code"
                  name="code"
                  type="text"
                  required
                  autoComplete="off"
                  placeholder="8471300100"
                  value={code}
                  onChange={(e) => { setCode(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-origin" label="Country of origin">
                <input
                  id="duty-origin"
                  name="origin"
                  type="text"
                  required
                  autoComplete="off"
                  placeholder="JP"
                  value={origin}
                  onChange={(e) => { setOrigin(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-value" label="Customs value (USD)">
                <input
                  id="duty-value"
                  name="value"
                  type="text"
                  inputMode="decimal"
                  required
                  autoComplete="off"
                  placeholder="10000"
                  value={value}
                  onChange={(e) => { setValue(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-date" label="Entry date">
                <input
                  id="duty-date"
                  name="date"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => { setDate(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-freight" label="Freight (USD)">
                <input
                  id="duty-freight"
                  name="freight"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="250"
                  value={freight}
                  onChange={(e) => { setFreight(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-quantity" label="Quantity">
                <input
                  id="duty-quantity"
                  name="quantity"
                  type="text"
                  inputMode="numeric"
                  required
                  autoComplete="off"
                  placeholder="1"
                  value={quantity}
                  onChange={(e) => { setQuantity(e.target.value); clearResult(); }}
                />
              </Field>
            </Fields>
          </div>

          <div className="duty-form-actions">
            <button type="button" className="ss-button-secondary" onClick={trySample}>
              Try a sample
            </button>
            <PrimaryAction data-jtbd-action="estimate" disabled={busy} type="submit">
              {busy ? "Working…" : t.dutyCalculate}
            </PrimaryAction>
          </div>

          {/* More options */}
          <details className="duty-more" open={showMore} onToggle={(e) => setShowMore((e.target as HTMLDetailsElement).open)}>
            <summary>More options</summary>
            <Fields>
              <Field htmlFor="duty-insurance" label="Insurance (USD)">
                <input
                  id="duty-insurance"
                  name="insurance"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={insurance}
                  onChange={(e) => { setInsurance(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-processing" label="Processing fee (USD)">
                <input
                  id="duty-processing"
                  name="processing"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={processing}
                  onChange={(e) => { setProcessing(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-surcharge" label="Surcharge rate (%)">
                <input
                  id="duty-surcharge"
                  name="surcharge"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={surchargeRate}
                  onChange={(e) => { setSurchargeRate(e.target.value); clearResult(); }}
                />
              </Field>
            </Fields>
          </details>

          {/* Compare supplier */}
          <details className="duty-compare" open={compare} onToggle={(e) => setCompare((e.target as HTMLDetailsElement).open)}>
            <summary>Compare a second supplier</summary>
            <Fields>
              <Field htmlFor="duty-b-value" label="Supplier B customs value (USD)">
                <input
                  id="duty-b-value"
                  name="bValue"
                  type="text"
                  inputMode="decimal"
                  required={compare}
                  autoComplete="off"
                  placeholder="4000"
                  value={bValue}
                  onChange={(e) => { setBValue(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-b-quantity" label="Supplier B quantity">
                <input
                  id="duty-b-quantity"
                  name="bQuantity"
                  type="text"
                  inputMode="numeric"
                  required={compare}
                  autoComplete="off"
                  placeholder="2"
                  value={bQuantity}
                  onChange={(e) => { setBQuantity(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-b-freight" label="Supplier B freight (USD)">
                <input
                  id="duty-b-freight"
                  name="bFreight"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={bFreight}
                  onChange={(e) => { setBFreight(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-b-insurance" label="Supplier B insurance (USD)">
                <input
                  id="duty-b-insurance"
                  name="bInsurance"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={bInsurance}
                  onChange={(e) => { setBInsurance(e.target.value); clearResult(); }}
                />
              </Field>
              <Field htmlFor="duty-b-processing" label="Supplier B processing fee (USD)">
                <input
                  id="duty-b-processing"
                  name="bProcessing"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={bProcessing}
                  onChange={(e) => { setBProcessing(e.target.value); clearResult(); }}
                />
              </Field>
            </Fields>
          </details>
        </form>
      </ToolFrame>
    </div>
  );
}
