// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.
//
// The site's to write and extend: the starter ships it empty.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // --- the shared chrome (components/site/SiteChrome.tsx) ---
  navMenu: "Menu",
  navMore: "More",
  navOpen: "Open the navigation menu",
  navClose: "Close the navigation menu",
  faqTitle: "Frequently asked questions",
  footerNote:
    "Estimates are informational, built from official tariff snapshots. Confirm the duty due with U.S. Customs and Border Protection before entry.",

  // --- HTS lookup (HtsPage) ---
  htsIntro: "Search the US tariff snapshot by keyword or code. Select a code to use it in the landed cost calculator.",
  htsExample: "Example from the current snapshot",
  htsSource: "Check the official HTS",
  htsDates: "The date shown is when this snapshot was taken. Check the official schedule for the revision and effective dates that apply to your entry.",
  htsReturn: "Select a code to open the calculator with that field filled in. Enter the shipment details there.",
  htsSearch: "Search the schedule",
  htsEndLine: "Search the full HTS snapshot again — numbers or plain words.",
  htsFieldLabel: "Description or HTS code",
  htsPlaceholder: "e.g. bicycles or 8712.00.25.00",
  htsNotReady: "Type a description or code first",
  htsHint: "Searches the snapshot on this page. Nothing is uploaded.",
  htsColumns: "HTS code|Description|General|Special|Other|Unit",
  htsResultOne: "1 matching line",
  htsResultMany: "matching lines",
  htsResultTruncated: "Showing the first 25 matches — narrow the query for the rest.",
  htsSnapshot: "Snapshot taken",
  htsErrorEmpty: "Type a description or a code to search.",

  // --- contact page (ContactForm, ContactPage) ---
  contactStored: "Message stored. We will reply to the address you gave.",
  contactFailed: "The message could not be stored. Please try again.",
  contactFormTitle: "Send a message",
  contactEmailLabel: "Your email",
  contactEmailPlaceholder: "you@company.com",
  contactMessageLabel: "Message",
  contactMessagePlaceholder: "How can we help?",
  contactSend: "Send message",

  // --- pricing page (PricingTiers, PricingPage) ---
  pricingPlansTitle: "Plans",
  pricingPerMonth: "/mo",
  pricingStartMonthly: "Start",
  pricingChooseYearly: "Choose",
  pricingPeriodLabel: "Billing period",
  pricingMonthly: "Monthly",
  pricingYearly: "Yearly",
  // --- the duty calculator (HomePage) ---
  dutyTry: "Try a sample",
  dutyLookup: "Find an HTS code",
  dutyFreight: "Freight (USD)",
  dutyInsurance: "Insurance (USD)",
  dutyExport: "Export CSV",
  dutyExportPending: "Checking export allowance…",
  dutyExportReady: "Download again",
  dutyExportRetry: "Retry CSV export",
  dutyExportHint: "CSV exports use your paid plan. Only the export request ID is sent. Shipment details stay on this device.",
  dutyExportUnknown: "The export could not be confirmed. Your estimate is still here. Retry this export with the same request ID.",
  dutyExportSignIn: "Sign in with a paid plan to export CSV. No export was used.",
  dutyExportPlan: "Your plan does not include this export. No export was used.",
  dutyExportLimit: "This month’s CSV allowance is used up. No additional export was used.",
  dutyExportFailed: "The download did not start. Download again using the same export.",
  dutyExportDone: "Your CSV is ready. Downloading the same file again uses no additional exports.",
  dutyQuantity: "Quantity (units)",
  dutyPositiveUnits: "Enter a positive whole quantity.",
  dutyFixFee: "Enter a nonnegative processing fee in USD.",
  dutyPerUnit: "per unit",
  dutySupplierA: "Supplier A",
  dutySupplierB: "Supplier B",
  dutyCompare: "Compare a second supplier",
  dutyShared: "Both estimates use the same origin, HTS code, entry date and duty rates.",
  dutyAssumptions: "Origin and date are labels only. The estimate uses the snapshot general rate unless overridden. Section 301 and antidumping default to zero. The default processing fee is an estimate of 0.3464% without a floor or ceiling. Harbor maintenance fees are excluded. Check these inputs under More options.",
  dutyTitle: "Calculate import duty and landed cost",
  dutyIntro:
    "Enter a shipment value and HTS code to estimate landed cost. Check the duty rate, additional charges and processing fee under More options.",
  dutyHint: "Amounts in USD. Results are estimates, not a customs ruling.",
  dutyFormLabel: "Import shipment details",
  dutyFieldOrigin: "Country of origin",
  dutyPlaceholderOrigin: "China",
  dutyFieldCode: "HTS code",
  dutyPlaceholderCode: "8471300100",
  dutyFieldValue: "Customs value",
  dutyPlaceholderValue: "10000",
  dutyFieldDate: "Entry date",
  dutyFieldFreight: "Freight & insurance",
  dutyPlaceholderFreight: "420",
  dutyMore: "More options",
  dutyFieldDutyRate: "Duty rate (%)",
  dutyPlaceholderDutyRate: "2.6",
  dutyFieldS301: "Section 301 duty (%)",
  dutyPlaceholderS301: "7.5",
  dutyFieldAD: "Antidumping duty (%)",
  dutyPlaceholderAD: "0",
  dutyFieldMPF: "MPF (USD)",
  dutyPlaceholderMPF: "32.71",
  dutyCalculate: "Estimate landed cost",
  dutyCalculating: "Estimating…",
  dutyMissing: "Fill in country of origin, HTS code and customs value",
  dutyWorking: "Reading the snapshot and adding the fees…",
  dutyComplete: "Landed cost estimated",
  dutyResultLabel: "Landed cost result",
  dutyLandedTotal: "Landed cost",
  dutyTotalUnits: "total",
  dutyResultLead:
    "Each total includes the shipment value, duties, processing fee, freight and insurance.",
  dutyRowsLabel: "Duty breakdown",
  dutyRowCustoms: "Customs value",
  dutyRowDuty: "Import duty",
  dutyRowS301: "Section 301",
  dutyRowAD: "Antidumping duty",
  dutyRowMPF: "Merchandise processing fee",
  dutyRowFreight: "Freight & insurance",
  dutyRowLanded: "Landed cost",
  dutyRowApplied: "included",
  dutyRowNone: "None",
  dutyNoteLabel: "Snapshot and assumptions",
  dutyAssumptionOrigin: "Country of origin: {value}",
  dutyAssumptionCode: "HTS code: {value}",
  dutyAssumptionRate: "Duty rate: {value}",
  dutyAssumptionS301: "Section 301: {value}",
  dutyAssumptionAD: "Antidumping duty: {value}",
  dutyAssumptionMPF: "MPF: {value}",
  dutyAssumptionSnapshot: "Snapshot: {value}",
  dutyAssumptionEffective: "Effective: {value}",
  dutyErrorTitle: "The estimate could not run",
  dutyErrorRetry: "Try again",
  dutyErrorFixRate:
    "The duty rate could not be read from the snapshot. Enter it under More options.",
  dutyErrorFixFreight:
    "Freight & insurance must be a number. Leave it at 0 if it is already in the customs value.",
  dutyErrorFixCode:
    "The HTS code was not found in the snapshot. Use a code like 8471300100, or check it on the HTS lookup page.",
  dutyErrorFixValue:
    "Customs value must be a number greater than zero.",
  dutyErrorGeneric: "Check the highlighted field and try again.",
  dutyToastSaved: "Landed cost estimated. See the breakdown above.",

  // --- the export paywall (DutyTool) ---
  dutyExportLimitTitle: "CSV export is a paid feature. Sign in with a paid plan to export this estimate.",
  dutyExportFree: "Free",
  dutyExportPaid: "Pro",
  dutyExportUnlimited: "50 a month",
  dutyExportWorkaround: "Copy the breakdown into a spreadsheet — estimates themselves are free.",
  /** Paywall card: CSV exports the free plan allows this month (LimitCard). */
  dutyPaywallFreeExports: "2 a month",
  dutyPaywallExportsUnit: "CSV exports",
  dutyPaywallFreeLabel: "Free plan",
  dutyPaywallPaidLabel: "Pro plan",
  /** Paywall card: CSV exports the paid plan allows this month (LimitCard). */
  dutyPaywallPaidExports: "50 a month",
  dutyWaitTitle: "The free plan takes a little longer",
  dutyWaitFree: "Free",
  dutyWaitPaid: "Pro",
  dutyWaitFreeLabel: "this run",
  dutyWaitPaidLabel: "typical paid run",
  dutyWaitFreeSeconds: "4",
  dutyWaitPaidSeconds: "2",
  dutyWaitDismiss: "Not now",
  dutyOfferTitle: "Your CSV export is ready.",
  dutyOfferBullets:
    "100 saved calculations and 50 CSV exports a month.|Landed cost with a snapshot and assumptions included.|10 rows per batch, and your rates re-read on every run.",

  // --- the HTS lookup (HtsPage) ---
  htsTitle: "HTS lookup",
  htsSearchLabel: "Search the US tariff schedule",
  htsSearchPlaceholder: "8471300100 or wireless",
  htsSearchButton: "Search the tariff schedule",
  htsSearching: "Searching…",
  htsMissing: "Enter an HTS code or a keyword",
  htsComplete: "Matches found",
  htsResultLabel: "Search results",
  htsWorking: "Searching the snapshot…",
  htsCountLabel: "Matches",
  htsCodeLabel: "HTS code",
  htsDescriptionLabel: "Description",
  htsGeneralLabel: "General",
  htsSpecialLabel: "Special",
  htsOtherLabel: "Other",
  htsUnitLabel: "Unit",
  htsEmpty: "No match in this snapshot. Try a shorter code or a keyword.",
  htsErrorTitle: "The search did not run",
  htsErrorRetry: "Try again",
  htsErrorGeneric: "Check the query and try again.",
  htsRowCopy: "Copy code {code}",
  htsRowCopied: "Copied",
  htsToastCopied: "HTS code copied to the clipboard.",

  // --- the contact form (ContactPage) ---
  contactFormLabel: "Send a message",
  contactFieldName: "Name",
  contactPlaceholderName: "Your name",
  contactFieldEmail: "Email for the reply",
  contactPlaceholderEmail: "you@example.com",
  contactFieldSubject: "Subject",
  contactPlaceholderSubject: "A result that looks wrong",
  contactFieldMessage: "Message",
  contactPlaceholderMessage:
    "What you entered, what you expected, and the HTS code and date if it involves a rate.",
  contactSubmit: "Send the message",
  contactSending: "Sending…",
  contactMissing: "Add an email and a message",
  contactSent: "Message stored. We will reply to {email}.",
  contactErrorTitle: "The message was not sent",
  contactErrorGeneric: "Check the fields and try again, or write to the address below.",
  contactErrorServer: "The server did not accept the message. Try again shortly.",
  contactErrorRate: "Too many messages just now. Try again in a few minutes.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
