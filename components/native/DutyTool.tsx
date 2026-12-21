"use client";

// The duty & landed cost estimate: the home page's tool.
// One bounded frame, one filled primary action, the result landing directly
// under it. The estimate itself runs through this site's duty-estimate
// capability (lib/capabilities.ts): the contract's expression does the
// landed-cost arithmetic, and the duty rate, description and snapshot date
// are read from the versioned HTS snapshot shipped with the site.

import { useEffect, useRef, useState } from "react";
import { runCapability } from "@/lib/capabilities";
import { data as htsData } from "@/lib/datasets/hts-rates";
import { formatMessage, formatNumber, type UiStrings } from "@/lib/ui-strings";
import { Field, Fields, PrimaryAction, ToolFrame } from "@/components/Layout";

type Row = { label: string; value: number; muted?: boolean };

type HtsRecord = (typeof htsData)["records"][number];

/** Digits only, so 8517.62 matches the snapshot's 8517.62.00. */
const digits = (code: string) => code.replace(/\D/g, "");
const num = (text: string) => Number(text.replace(/[,\s$]/g, ""));

/** Ad-valorem percent from a snapshot rate cell: "Free" → 0, "8.5%" → 8.5,
 * a specific-duty or compound rate ("2.6¢/kg") has no percent → null. */
function adValorem(cell: string | undefined): number | null {
  if (!cell) return null;
  const text = cell.trim().toLowerCase();
  if (text === "free") return 0;
  const pct = text.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) return Number(pct[1]);
  return null;
}

function findRecord(code: string): HtsRecord | undefined {
  const want = digits(code);
  if (!want) return undefined;
  return (
    htsData.records.find((r) => digits(r.code) === want) ??
    htsData.records.find((r) => digits(r.code).startsWith(want))
  );
}

export function DutyTool({ t, language = "en" }: { t: UiStrings; language?: string }) {
  const [origin, setOrigin] = useState("");
  const [code, setCode] = useState("");
  const [value, setValue] = useState("");
  const [date, setDate] = useState("");
  const [freight, setFreight] = useState("");
  const [dutyRate, setDutyRate] = useState("");
  const [s301, setS301] = useState("");
  const [ad, setAd] = useState("");
  const [mpf, setMpf] = useState("");

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ landedTotal: number; perUnit: number; rows: Row[]; note: string } | null>(null);
  const [error, setError] = useState<{ message: string; fix: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "working" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const resultRef = useRef<HTMLDivElement>(null);

  const ready = origin.trim() !== "" && code.trim() !== "" && value.trim() !== "";
  const money = (n: number) =>
    formatNumber(n, language, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n: number) => `${formatNumber(n, language, { maximumFractionDigits: 2 })}%`;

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
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setToast(null);
    setPhase("working");
    try {
      const customs = num(value);
      if (!Number.isFinite(customs) || customs <= 0) throw new FixError(t.dutyErrorFixValue);
      const freightUsd = num(freight) || 0;
      if (freightUsd < 0) throw new FixError(t.dutyErrorFixFreight);

      const record = findRecord(code);
      const snapshot = htsData.observedAt;
      const rateCell = record?.general ?? "";
      const autoRate = adValorem(rateCell);
      // More options override the snapshot; empty fields mean "read it for me".
      const ratePct = manualPct(dutyRate) ?? autoRate;
      if (ratePct === null) throw new FixError(t.dutyErrorFixRate);
      const s301Pct = manualPct(s301) ?? 0;
      const adPct = manualPct(ad) ?? 0;
      const mpfUsd = manualUsd(mpf) ?? customs * 0.003464;

      const duty = customs * (ratePct / 100);
      const s301Usd = customs * (s301Pct / 100);
      const adUsd = customs * (adPct / 100);

      const perUnit = await runCapability("duty-estimate", {
        customs_value: customs,
        duty_rate: ratePct / 100,
        surcharge_rate: (s301Pct + adPct) / 100,
        mpf_rate: customs > 0 ? mpfUsd / customs : 0,
        hmf_rate: 0,
        freight_value: freightUsd,
        insurance_value: 0,
        quantity: 1,
      }).then((out) => Number(String(out.value?.value ?? "").replace(/[^\d.]/g, "")));

      if (!Number.isFinite(perUnit)) throw new FixError(t.dutyErrorGeneric);

      const landedTotal = perUnit;
      const rows: Row[] = [
        { label: t.dutyRowCustoms, value: customs },
        { label: t.dutyRowDuty, value: duty, muted: ratePct === 0 },
        { label: t.dutyRowS301, value: s301Usd, muted: s301Pct === 0 },
        { label: t.dutyRowAD, value: adUsd, muted: adPct === 0 },
        { label: t.dutyRowMPF, value: mpfUsd },
        { label: t.dutyRowFreight, value: freightUsd, muted: freightUsd === 0 },
        { label: t.dutyRowLanded, value: landedTotal },
      ];
      const noteParts = [
        formatMessage(t.dutyAssumptionOrigin, { value: origin.trim() }),
        formatMessage(t.dutyAssumptionCode, { value: record?.code ?? code.trim() }),
        record?.description ? record.description : "",
        formatMessage(t.dutyAssumptionRate, {
          value: rateCell
            ? ratePct === autoRate
              ? `${rateCell} (snapshot)`
              : pct(ratePct)
            : pct(ratePct),
        }),
        formatMessage(t.dutyAssumptionSnapshot, { value: snapshot }),
      ].filter(Boolean);
      setResult({ landedTotal, perUnit, rows, note: noteParts.join(" · ") });
      setPhase("done");
      setProgress(100);
      setToast(t.dutyToastSaved);
      window.setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 60);
    } catch (err) {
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
      setError({ message: err instanceof Error ? err.message : t.dutyErrorGeneric, fix });
      setPhase("idle");
      setProgress(0);
    } finally {
      setBusy(false);
    }
  }

  const state = busy ? "working" : error ? "error" : result ? "success" : "idle";

  return (
    <>
      <div className="duty-frame" data-capability="duty-estimate" data-operation="estimate" data-state={state}>
      <ToolFrame
        id="tool"
        label={t.dutyFormLabel}
        state={state}
        error={error ? "duty_invalid_input" : undefined}
        result={
          result ? (
            <div ref={resultRef} data-testid="duty-result" data-tool-output="duty-estimate">
              <p className="tt-result-total" data-testid="duty-total">
                <span className="tt-result-total-label">{t.dutyLandedTotal}</span>
                <span className="tt-result-total-value">{money(result.landedTotal)}</span>
              </p>
              <p className="tt-result-lead">{t.dutyResultLead}</p>
              <h3 className="tt-result-heading">{t.dutyRowsLabel}</h3>
              <table className="ss-data">
                <caption className="ss-sr">{t.dutyResultLabel}</caption>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.label} className={row.label === t.dutyRowLanded ? "tt-row-total" : undefined}>
                      <th scope="row">{row.label}</th>
                      <td>{money(row.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="tt-result-note">{result.note}</p>
            </div>
          ) : null
        }
      >
        <Fields>
          <Field label={t.dutyFieldOrigin} htmlFor="duty-origin">
            <input
              id="duty-origin"
              type="text"
              name="origin"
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
              name="code"
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.dutyPlaceholderCode}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Field label={t.dutyFieldValue}>
            <input
              type="text"
              name="value"
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.dutyPlaceholderValue}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <span className="ss-field-hint">{t.dutyHint}</span>
          </Field>
          <Field label={t.dutyFieldDate}>
            <input type="date" name="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t.dutyFieldFreight}>
            <input
              type="text"
              name="freight"
              inputMode="decimal"
              autoComplete="off"
              placeholder={t.dutyPlaceholderFreight}
              value={freight}
              onChange={(e) => setFreight(e.target.value)}
            />
          </Field>
        </Fields>

        <details className="tt-more" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary>{t.dutyMore}</summary>
          <Fields>
            <Field label={t.dutyFieldDutyRate}>
              <input type="text" inputMode="decimal" placeholder={t.dutyPlaceholderDutyRate} value={dutyRate} onChange={(e) => setDutyRate(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldS301}>
              <input type="text" inputMode="decimal" placeholder={t.dutyPlaceholderS301} value={s301} onChange={(e) => setS301(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldAD}>
              <input type="text" inputMode="decimal" placeholder={t.dutyPlaceholderAD} value={ad} onChange={(e) => setAd(e.target.value)} />
            </Field>
            <Field label={t.dutyFieldMPF}>
              <input type="text" inputMode="decimal" placeholder={t.dutyPlaceholderMPF} value={mpf} onChange={(e) => setMpf(e.target.value)} />
            </Field>
          </Fields>
        </details>

        {error && (
          <p className="tt-error" role="alert">
            <strong>{t.dutyErrorTitle}</strong> {error.message} {error.fix}
          </p>
        )}
        {phase === "working" && (
          <div className="ss-progress" role="progressbar" aria-label={t.dutyWorking} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="ss-progress-track"><div className="ss-progress-fill" style={{ width: `${progress}%` }} /></div>
            <span className="ss-progress-label">{t.dutyWorking}</span>
          </div>
        )}
        <PrimaryAction
          data-jtbd-action="estimate"
          hint={ready ? undefined : t.dutyMissing}
          onClick={estimate}
          disabled={busy}
          aria-busy={busy || undefined}
          aria-disabled={!ready || undefined}
        >
          {busy ? t.dutyCalculating : t.dutyCalculate}
        </PrimaryAction>
      </ToolFrame>
      <div className="ss-toast" data-state={toast ? "visible" : "hidden"} aria-hidden={!toast}>
        {toast}
      </div>
      </div>
    </>
  );
}

class FixError extends Error {
  fix: string;
  constructor(fix: string) {
    super(fix);
    this.fix = fix;
  }
}

/** A percent typed into More options ("7.5", "7.5%"), or undefined when empty. */
function manualPct(text: string): number | undefined {
  if (!text.trim()) return undefined;
  const n = Number(text.replace(/[%\s]/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

/** A USD amount typed into More options, or undefined when empty. */
function manualUsd(text: string): number | undefined {
  if (!text.trim()) return undefined;
  const n = num(text);
  return Number.isFinite(n) ? n : undefined;
}
