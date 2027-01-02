"use client";

// All fee arithmetic and CSV data stay on this device.
// One bounded frame, one filled primary action, the result landing directly
// under it. The estimate itself runs through this site's duty-estimate
// capability (lib/capabilities.ts): the contract checks per-unit amounts against
// the rounded shipment rows, and the duty rate, description and snapshot date
// are read from the versioned HTS snapshot shipped with the site.

import "./tariff-tools.css";
import { useEffect, useRef, useState } from "react";
import { runCapability } from "@/lib/capabilities";
import { data as htsData } from "@/lib/datasets/hts-rates";
import { track } from "@/lib/shipsite-events";
import { formatMessage, formatNumber, type UiStrings } from "@/lib/ui-strings";
import { Field, Fields, PrimaryAction, ToolFrame } from "@/components/Layout";

type Row = { label: string; value: number; muted?: boolean };

export type Estimate = { landedTotal: number; perUnit: number; units: number; insuranceCents: number; rows: Row[] };

type HtsRecord = (typeof htsData)["records"][number];

const digits = (code: string) => code.replace(/[\s.\-]/g, "");

/** Only a standalone percentage or a free rate is suitable for automatic calculation. */
function adValorem(cell: string | undefined): number | null {
  if (!cell) return null;
  const text = cell.trim().toLowerCase();
  if (text === "free") return 0;
  const pct = text.match(/^(\d+(?:\.\d+)?)\s*%$/);
  if (pct) return Number(pct[1]);
  return null;
}

function findRecord(code: string): HtsRecord | undefined {
  const want = digits(code.trim());
  if (!/^\d{2,10}$/.test(want)) return undefined;
  return htsData.records.find(r => digits(r.code) === want);
}

export function DutyTool({ t, language = "en" }: { t: UiStrings; language?: string }) {
  const [origin, setOrigin] = useState("");
  const [code, setCode] = useState("");
  const [value, setValue] = useState("");
  const [date, setDate] = useState("");
  const [freight, setFreight] = useState("");
  const [insurance, setInsurance] = useState("");
  const [otherInsurance, setOtherInsurance] = useState("");
  const [dutyRate, setDutyRate] = useState("");
  const [s301, setS301] = useState("");
  const [ad, setAd] = useState("");
  const [mpf, setMpf] = useState("");

  const [quantity, setQuantity] = useState("1");
  const [compare, setCompare] = useState(false);
  const [otherValue, setOtherValue] = useState("");
  const [otherQuantity, setOtherQuantity] = useState("1");
  const [otherFreight, setOtherFreight] = useState("");
  const [otherMpf, setOtherMpf] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ revision: number; quotes: Estimate[]; note: string } | null>(null);
  const [error, setError] = useState<{ message: string; fix: string; codes?: string[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "working" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const resultRef = useRef<HTMLDivElement>(null);

  // Conversion step 1 (measurement): each real calculation attempt reports one
  // usage event. The key is the submitted inputs, so pressing "Estimate" twice
  // on the same inputs does not double-count, while a genuinely new
  // calculation does. The completion event below is keyed to the same attempt,
  // so it fires reliably even when the working state is too brief for a DOM
  // MutationObserver to see a transition.
  const usageKey = () =>
    [origin, code, value, quantity, date, freight, insurance, otherInsurance, dutyRate, s301, ad, mpf, compare, otherValue, otherQuantity, otherFreight, otherMpf].join(":");
  const [realSuccess, setRealSuccess] = useState(false);
  const lastAttemptRef = useRef<string | null>(null);

  // Edits supersede any calculation or export awaiting a reply.
  const revision = useRef(0);
  function clearResult() {
    revision.current++;
    setResult(null);
    setError(null);
    setToast(null);
    setPhase("idle");
  }

  useEffect(() => {
    function applySelection() {
      const selected = /^#hts=(\d{2,10})$/.exec(window.location.hash)?.[1];
      if (!selected || !findRecord(selected)) return;
      clearResult();
      setCode(selected);
      document.getElementById("duty-code")?.focus();
    }
    applySelection();
    window.addEventListener("hashchange", applySelection);
    return () => window.removeEventListener("hashchange", applySelection);
  }, []);

  function trySample() {
    clearResult();
    setCode("8471300100");
    setOrigin("Japan");
    setValue("10000");
    setDate(htsData.observedAt.slice(0, 10));
    setFreight("250");
    setQuantity("1");
    setInsurance("");
    setDutyRate("");
    setS301("");
    setAd("");
    setMpf("");
    setCompare(false);
    setOtherValue("");
    setOtherQuantity("1");
    setOtherInsurance("");
    setOtherFreight("");
    setOtherMpf("");
  }

  const ready = origin.trim() !== "" && code.trim() !== "" && value.trim() !== "";
  const money = (n: number) =>
    formatNumber(n, language, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n: number) => `${formatNumber(n, language, { maximumFractionDigits: 12 })}%`;

  useEffect(() => {
    if (phase !== "working") return;
    setProgress(0);
    const started = Date.now();
    const id = window.setInterval(() => {
      const elapsed = Date.now() - started;
      setProgress(Math.min(92, Math.round((elapsed / 700) * 92)));
    }, 60);
    return () => window.clearInterval(id);
  }, [phase]);

  async function estimate() {
    if (busy) return;
    const current = ++revision.current;
    if (!ready) {
      setResult(null);
      setError({ message: t.dutyMissing, fix: "" });
      setPhase("idle");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setToast(null);
    setRealSuccess(false);
    setPhase("working");
    const attempt = usageKey();
    const firstTry = lastAttemptRef.current !== attempt;
    if (firstTry) lastAttemptRef.current = attempt;
    // Conversion step 1 (orq_r1x7fa4aq7): one usage event per real calculation
    // attempt, reported explicitly here rather than through a DOM observer,
    // so a too-brief "working" state is still measured.
    if (firstTry) track("task_start", { tool: "duty-estimate" });
    try {
      const record = findRecord(code);
      if (!record) {
        // Normalize dots/spaces, then offer the closest snapshot codes right
        // in the error so a mistyped or partial code is one click away.
        const want = digits(code.trim()).replace(/\D/g, "");
        const prefix = want.length >= 2 ? htsData.records.filter((r) => digits(r.code).startsWith(want)) : [];
        const pool = (prefix.length ? prefix : want.length >= 4 ? htsData.records.filter((r) => digits(r.code).includes(want)) : []).slice(0, 4);
        throw new FixError(
          pool.length ? `${t.dutyErrorFixCode} ${t.dutyErrorTryCodes}` : t.dutyErrorFixCode,
          pool.map((r) => r.code)
        );
      }
      const snapshot = htsData.observedAt;
      const rateCell = record?.general ?? "";
      const autoRate = adValorem(rateCell);
      // More options override the snapshot; empty fields mean "read it for me".
      const ratePct = dutyRate.trim() ? manualPct(dutyRate) : autoRate;
      const s301Pct = s301.trim() ? manualPct(s301) : 0;
      const adPct = ad.trim() ? manualPct(ad) : 0;
      if (ratePct == null || s301Pct == null || adPct == null || Math.min(ratePct, s301Pct, adPct) < 0) {
        throw new FixError(t.dutyErrorFixRate);
      }
      // Compute each charge once, in cents. Rounding a unit price must never change the shipment total.
      const quote = async (price: string, count: string, shipping: string, fee: string, insuranceValue: string): Promise<Estimate> => {
        const units = Number(count);
        if (!/^\d+$/.test(count) || !Number.isSafeInteger(units) || units < 1) throw new FixError(t.dutyPositiveUnits);
        const amount = (text: string, fix: string) => {
          const clean = text.trim().replace(/^\$\s*/, "");
          if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(clean)) throw new FixError(fix);
          const [whole, fraction = ""] = clean.replace(/,/g, "").split(".");
          const n = Number(whole + fraction.padEnd(2, "0"));
          if (!Number.isSafeInteger(n)) throw new FixError(fix);
          return n;
        };
        const base = amount(price, t.dutyErrorFixValue);
        if (!base) throw new FixError(t.dutyErrorFixValue);
        const freightCents = shipping.trim() ? amount(shipping, t.dutyErrorFixFreight) : 0;
        const insuranceCents = insuranceValue.trim() ? amount(insuranceValue, t.dutyErrorFixFreight) : 0;
        const charge = (rate: number) => {
          const [n, decimals = ""] = String(rate).split(".");
          if (!/^\d+$/.test(n + decimals) || decimals.length > 12) throw new FixError(t.dutyErrorFixRate);
          const denominator = BigInt("1" + "0".repeat(decimals.length + 2));
          return Number((BigInt(base) * BigInt(n + decimals) + denominator / BigInt(2)) / denominator);
        };
        const duty = charge(ratePct);
        const section = charge(s301Pct);
        const dumping = charge(adPct);
        const processing = fee.trim() ? amount(fee, t.dutyFixFee) : charge(0.3464);
        const total = base + duty + section + dumping + processing + freightCents + insuranceCents;
        if (!Number.isSafeInteger(total)) throw new FixError(t.dutyErrorFixValue);
        const out = await runCapability("duty-estimate", {
          customs_value: base / 100, duty_rate: duty / base, surcharge_rate: (section + dumping) / base,
          mpf_rate: processing / base, hmf_rate: 0, freight_value: freightCents / 100, insurance_value: insuranceCents / 100, quantity: units,
        }, { expression: "round((round(customs_value * 100) + round(customs_value * duty_rate * 100) + round(customs_value * surcharge_rate * 100) + round(customs_value * mpf_rate * 100) + round(customs_value * hmf_rate * 100) + round(freight_value * 100) + round(insurance_value * 100)) / quantity) / 100" });
        const perUnit = Number(String(out.value?.value ?? "").replace(/\s+USD$/, ""));
        if (!Number.isFinite(perUnit) || Math.round(perUnit * 100) !== Math.round(total / units)) throw new FixError(t.dutyErrorGeneric);
        const landedTotal = total / 100;
        return { units, perUnit, landedTotal, insuranceCents, rows: [
          { label: t.dutyRowCustoms, value: base / 100 },
          { label: t.dutyRowDuty, value: duty / 100, muted: !duty },
          { label: t.dutyRowS301, value: section / 100, muted: !section },
          { label: t.dutyRowAD, value: dumping / 100, muted: !dumping },
          { label: t.dutyRowMPF, value: processing / 100 },
          { label: t.dutyRowFreight, value: (freightCents + insuranceCents) / 100, muted: !freightCents && !insuranceCents },
          { label: t.dutyRowLanded, value: landedTotal },
        ] };
      };
      const quotes = [await quote(value, quantity, freight, mpf, insurance)];
      if (compare) quotes.push(await quote(otherValue, otherQuantity, otherFreight, otherMpf, otherInsurance));
      if (revision.current !== current) return;
      const noteParts = [
        date ? t.dutyFieldDate + ": " + date : "",
        formatMessage(t.dutyAssumptionOrigin, { value: origin.trim() }),
        formatMessage(t.dutyAssumptionCode, { value: record?.code ?? code.trim() }),
        formatMessage(t.dutyAssumptionRate, {
          value: !dutyRate.trim() && rateCell
            ? ratePct === autoRate
              ? `${rateCell} (snapshot)`
              : pct(ratePct)
            : pct(ratePct),
        }),
        formatMessage(t.dutyAssumptionS301, { value: pct(s301Pct) }),
        formatMessage(t.dutyAssumptionAD, { value: pct(adPct) }),
        formatMessage(t.dutyAssumptionSnapshot, { value: snapshot }),
      ].filter(Boolean);
      setResult({ revision: current, quotes, note: noteParts.join(" · ") });
      setPhase("done");
      setProgress(100);
      setToast(t.dutyToastSaved);
      if (firstTry) track("task_complete", { tool: "duty-estimate" });
      setRealSuccess(true);
      window.setTimeout(() => {
        if (revision.current === current) resultRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
      }, 60);
    } catch (err) {
      if (revision.current !== current) return;
      const msg = err instanceof Error ? err.message : "";
      const fix =
        err instanceof FixError
          ? err.fix
          : /duty rate|rate/i.test(msg)
            ? t.dutyErrorFixRate
            : /freight|insurance/i.test(msg)
              ? t.dutyErrorFixFreight
              : /hts|code/i.test(msg)
                ? t.dutyErrorFixCode
                : /value|customs/i.test(msg)
                  ? t.dutyErrorFixValue
                  : t.dutyErrorGeneric;
      setError({
        message: err instanceof FixError ? "" : err instanceof Error ? err.message : t.dutyErrorGeneric,
        fix,
        codes: err instanceof FixError ? err.codes : undefined,
      });
      setPhase("idle");
      setProgress(0);
      if (firstTry) track("task_error", { tool: "duty-estimate" });
    } finally {
      setBusy(false);
    }
  }

  const state = busy ? "working" : error ? "error" : result ? "success" : "idle";
  const codeDigits = digits(code.trim()).replace(/\D/g, "");
  const suggestions =
    codeDigits.length >= 2 && !findRecord(code)
      ? htsData.records.filter((r) => digits(r.code).startsWith(codeDigits)).slice(0, 6)
      : [];

  return (
    <>
      <div className="duty-frame" data-capability="duty-estimate" data-operation="estimate" data-state={state}
        onChangeCapture={clearResult}>
      <ToolFrame
        id="duty-tool"
        label={t.dutyFormLabel}
        state={state}
        error={error ? "duty_invalid_input" : undefined}
        result={
          result ? (
            <div ref={resultRef} data-testid="duty-result" data-tool-output="duty-estimate">
              <p className="tt-result-lead">{t.dutyResultLead}</p>
              <div className="tt-quotes" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,22rem),1fr))", gap: "1.5rem" }}>
                {result.quotes.map((q, i) => (
                  <section key={i} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    {result.quotes.length > 1 && <h3>{i ? t.dutySupplierB : t.dutySupplierA}</h3>}
                    <p className="tt-result-total" data-testid={i ? "duty-total-b" : "duty-total"} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "baseline" }}>
                      <span className="tt-result-total-label">{t.dutyLandedTotal}</span>
                      <strong className="tt-result-total-value" style={{ fontSize: "clamp(1.125rem, 5cqi, 1.5rem)" }}>{money(q.landedTotal)}</strong>
                    </p>
                    <table className="ss-data" style={{ tableLayout: "auto", width: "100%", fontSize: "clamp(0.875rem, 4cqi, 1rem)" }}>
                      <caption>{t.dutyRowsLabel}</caption>
                      <tbody>
                        {q.rows.map((row) => (
                          <tr key={row.label} className={row.label === t.dutyRowLanded ? "tt-row-total" : undefined}>
                            <th scope="row" style={{ paddingInline: "0.15rem", textAlign: "left" }}>{row.label}</th>
                            <td style={{ paddingInline: "0.15rem", width: "43%", textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{money(row.value)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <th scope="row" style={{ paddingInline: "0.15rem", textAlign: "left" }}>{t.dutyPerUnit} (×{q.units})</th>
                          <td data-unit-price style={{ paddingInline: "0.15rem", textAlign: "right", whiteSpace: "nowrap" }}>{money(q.perUnit)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </section>
                ))}
              </div>
              <p className="tt-result-note">{result.note}</p>
              <p className="tt-result-lead">{t.dutyAssumptions}</p>
              <CsvExport key={result.revision} t={t} quotes={result.quotes} />
            </div>
          ) : null
        }
      >
        <Fields columns={3}>
          <Field label={t.dutyFieldOrigin} htmlFor="duty-origin">
            <input
              id="duty-origin"
              type="text"
              name="origin" required
              autoComplete="off"
              list="duty-countries"
              placeholder={t.dutyPlaceholderOrigin}
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
            />
            <datalist id="duty-countries">
              {["China", "Vietnam", "Mexico", "Germany", "Japan", "Canada", "India", "Taiwan", "South Korea", "Italy"].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={t.dutyFieldCode} htmlFor="duty-code">
              <input
                id="duty-code"
              type="text"
              name="code" required
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.dutyPlaceholderCode}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            {suggestions.length > 0 && (
              <div className="tt-suggest" role="group" aria-label={t.dutySuggestLabel}>
                {suggestions.map((r) => (
                  <button key={r.code} type="button" className="tt-suggest-item"
                    onClick={() => { clearResult(); setCode(r.code); }}>
                    <strong>{r.code}</strong> <span>{r.description}</span>
                  </button>
                ))}
              </div>
            )}
            <a className="ss-field-hint" href="/hts/">{t.dutyLookup}</a>
          </Field>
          <Field label={t.dutyFieldValue} htmlFor="duty-customs">
            <input id="duty-customs"
              type="text"
              name="value" required
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.dutyPlaceholderValue}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <span className="ss-field-hint">{t.dutyHint}</span>
          </Field>
          <Field label={t.dutyFieldDate} htmlFor="duty-date">
            <input id="duty-date" type="date" name="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t.dutyFreight} htmlFor="duty-freight">
            <input id="duty-freight"
              type="text"
              name="freight"
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.dutyPlaceholderFreight}
              value={freight}
              onChange={(e) => setFreight(e.target.value)}
            />
          </Field>
          <Field label={t.dutyQuantity} htmlFor="duty-quantity">
            <input id="duty-quantity" type="text" name="quantity" required inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value)} />
          </Field>
        </Fields>

        <details className="tt-more" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>{t.dutyMore}</summary>
          {open && <Fields columns={2}>
            <Field label={t.dutyInsurance} htmlFor="duty-insurance">
              <input id="duty-insurance" name="insurance" type="text" inputMode="decimal" value={insurance} onChange={e => setInsurance(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldDutyRate} htmlFor="duty-duty">
              <input id="duty-duty" name="duty" type="text" inputMode="decimal" placeholder={t.dutyPlaceholderDutyRate} value={dutyRate} onChange={(e) => setDutyRate(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldS301} htmlFor="duty-s301">
              <input id="duty-s301" name="s301" type="text" inputMode="decimal" placeholder={t.dutyPlaceholderS301} value={s301} onChange={(e) => setS301(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldAD} htmlFor="duty-ad">
              <input id="duty-ad" name="ad" type="text" inputMode="decimal" placeholder={t.dutyPlaceholderAD} value={ad} onChange={(e) => setAd(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldMPF} htmlFor="duty-mpf">
              <input id="duty-mpf" name="mpf" type="text" inputMode="decimal" placeholder={t.dutyPlaceholderMPF} value={mpf} onChange={(e) => setMpf(e.target.value)} />
            </Field>
          </Fields>}
        </details>

        <label className="tt-compare"><input type="checkbox" name="compare" checked={compare} onChange={e => setCompare(e.target.checked)} /> {t.dutyCompare}</label>
        {compare && <fieldset style={{ minWidth: 0 }}>
          <legend>{t.dutySupplierB}</legend>
          <p>{t.dutyShared}</p>
          <Fields columns={2}>
            <Field label={t.dutyFieldValue} htmlFor="duty-customs-b"><input id="duty-customs-b" name="value-b" required inputMode="decimal" value={otherValue} onChange={e => setOtherValue(e.target.value)} /></Field>
            <Field label={t.dutyFreight} htmlFor="duty-freight-b"><input id="duty-freight-b" name="freight-b" inputMode="decimal" value={otherFreight} onChange={e => setOtherFreight(e.target.value)} /></Field>
            <Field label={t.dutyQuantity} htmlFor="duty-quantity-b"><input id="duty-quantity-b" name="quantity-b" required inputMode="numeric" value={otherQuantity} onChange={e => setOtherQuantity(e.target.value)} /></Field>
            <Field label={t.dutyInsurance} htmlFor="duty-insurance-b"><input id="duty-insurance-b" name="insurance-b" inputMode="decimal" value={otherInsurance} onChange={e => setOtherInsurance(e.target.value)} /></Field>
            <Field label={t.dutyFieldMPF} htmlFor="duty-mpf-b"><input id="duty-mpf-b" name="mpf-b" inputMode="decimal" placeholder={t.dutyPlaceholderMPF} value={otherMpf} onChange={e => setOtherMpf(e.target.value)} /></Field>
          </Fields>
        </fieldset>}
        {error && (
          <p className="tt-error" role="alert">
            <strong>{t.dutyErrorTitle}</strong> {error.message} {error.fix}
            {error.codes?.length ? (
              <span className="tt-suggest tt-suggest-inline">
                {error.codes.map((c) => (
                  <button key={c} type="button" className="tt-suggest-item"
                    onClick={() => { clearResult(); setCode(c); }}>{c}</button>
                ))}
              </span>
            ) : null}
          </p>
        )}
        {phase === "working" && (
          <div className="ss-progress" role="progressbar" aria-label={t.dutyWorking} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="ss-progress-track"><div className="ss-progress-fill" style={{ width: `${progress}%` }} /></div>
            <span className="ss-progress-label">{t.dutyWorking}</span>
          </div>
        )}
        <div className="tt-buttons">
        <PrimaryAction
          type="button"
          data-jtbd-action="estimate"
          hint={ready ? undefined : t.dutyMissing}
          onClick={estimate}
          disabled={busy}
          aria-busy={busy || undefined}
        >
          {busy ? t.dutyCalculating : t.dutyCalculate}
        </PrimaryAction>
        <button className="tt-secondary" type="button" onClick={trySample} disabled={busy}>{t.dutyTry}</button>
        </div>
      </ToolFrame>
      {realSuccess && result ? (
        <p className="ss-smallprint duty-feedback">
          <a href="/contact/">{t.feedbackInviteLink}</a>
          <span> — {t.feedbackInviteText}</span>
        </p>
      ) : null}
      <div role="status" className="ss-toast" data-state={toast ? "visible" : "hidden"} aria-hidden={!toast}>
        {toast}
      </div>
      </div>
    </>
  );
}

class FixError extends Error {
  fix: string;
  codes?: string[];
  constructor(fix: string, codes?: string[]) {
    super(fix);
    this.fix = fix;
    this.codes = codes;
  }
}

/** A percent typed into More options ("7.5", "7.5%"), or undefined when empty. */
function manualPct(text: string): number | undefined {
  if (!text.trim()) return undefined;
  if (!/^\d+(?:\.\d+)?\s*%?$/.test(text.trim())) return undefined;
  const n = Number(text.trim().replace(/%$/, ""));
  return Number.isFinite(n) ? n : undefined;
}


// Serialize the same ordered money rows the visitor can inspect.
function dutyCsv(quotes: readonly Estimate[]): string {
  const lines = ["supplier,quantity,customs_usd,duty_usd,section301_usd,antidumping_usd,processing_usd,freight_usd,landed_usd,unit_usd,insurance_usd"];
  if (!quotes.length || quotes.length > 2) throw Error("Missing comparison");
  for (const [i, q] of quotes.entries()) {
    const cents = q.rows.map(row => Math.round(row.value * 100));
    const units = q.units;
    // cents[5] is the merged freight+insurance row; split insurance back out for the CSV.
    const insuranceCents = q.insuranceCents;
    if (!Number.isSafeInteger(insuranceCents) || insuranceCents < 0 || insuranceCents > cents[5]) throw Error("Invalid insurance cents");
    const freightCents = cents[5] - insuranceCents;
    if (cents.length !== 7 || !cents.every(x => Number.isSafeInteger(x) && x >= 0) ||
        !Number.isSafeInteger(units) || units <= 0 ||
        cents.slice(0,-1).reduce((a,b)=>a+b,0) !== cents[6] ||
        Math.round(q.landedTotal * 100) !== cents[6] ||
        Math.round(q.perUnit * 100) !== Math.round(cents[6] / units)) throw Error("Inconsistent estimate");
    lines.push([i ? "B" : "A", units, ...q.rows.slice(0, 5).map(row => row.value.toFixed(2)), (freightCents / 100).toFixed(2), (cents[6] / 100).toFixed(2), q.perUnit.toFixed(2), (insuranceCents / 100).toFixed(2)].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
function CsvExport({ quotes, t }: { quotes: Estimate[]; t: UiStrings }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(t.dutyExportHint);
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(false);
  const requestId = useRef<string | null>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const locked = useRef(false);
  const authorized = useRef(false);

  async function download() {
    const initialButton = exportButton.current;
    if (locked.current || !initialButton) return;
    locked.current = true;
    setPending(true);
    setMessage(t.dutyExportPending);
    const stillCurrent = () => initialButton.isConnected && exportButton.current === initialButton;
    try {
      if (!authorized.current) {
        requestId.current ??= crypto.randomUUID();
        const response = await fetch("/api/export/csv", {
          method: "POST",
          credentials: "same-origin",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: requestId.current }),
          signal: AbortSignal.timeout(15000),
        });
        if (!stillCurrent()) return;
        if (response.status === 401 || response.status === 403 || response.status === 429) {
          const reason = await response.json().catch(() => null);
          if (!stillCurrent()) return;
          setMessage(response.status === 401 ? t.dutyExportSignIn
            : response.status === 429 || reason?.error === "exceeded" ? t.dutyExportLimit : t.dutyExportPlan);
          setRetry(false);
          return;
        }
        const body = await response.json();
        if (!stillCurrent()) return;
        if (!response.ok || body?.ok !== true) throw new Error("export_unconfirmed");
        authorized.current = true;
        setReady(true);
        setRetry(false);
      }
      const url = URL.createObjectURL(new Blob([dutyCsv(quotes)], { type: "text/csv;charset=utf-8" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = "duty-estimate.csv";
        document.body.append(link);
        try { link.click(); } finally { link.remove(); }
        setMessage(t.dutyExportDone);
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      if (!stillCurrent()) return;
      setRetry(!authorized.current);
      setMessage(authorized.current ? t.dutyExportFailed : t.dutyExportUnknown);
    } finally {
      locked.current = false;
      if (stillCurrent()) setPending(false);
    }
  }

  return (
    <div className="tt-export">
      <button type="button" ref={exportButton} className="tt-secondary" disabled={pending}
        onClick={() => void download()} aria-busy={pending} aria-describedby="duty-export-status">
        {pending ? t.dutyExportPending : ready ? t.dutyExportReady : retry ? t.dutyExportRetry : t.dutyExport}
      </button>
      <p role="status" className="ss-field-hint" id="duty-export-status">{message}</p>
    </div>
  );
}
