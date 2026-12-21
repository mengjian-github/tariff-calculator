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
  htsSearch: "Search the schedule",
  htsEndLine: "Search the full HTS snapshot again — numbers or plain words.",
  htsFieldLabel: "Description or HTS code",
  htsPlaceholder: "e.g. bicycles or 8712.00.2600",
  htsNotReady: "Type a description or code first",
  htsHint: "Searches the snapshot on this page; nothing is uploaded.",
  htsColumns: "HTS code|Description|General|Special|Other|Unit",
  htsResultOne: "1 matching line",
  htsResultMany: "matching lines",
  htsResultTruncated: "Showing the first 40 matches — narrow the query for the rest.",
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
  dutyTitle: "Calculate import duty and landed cost",
  dutyIntro:
    "Enter the country of origin, HTS code, customs value, entry date and freight & insurance. The estimate fills the duty rate, Section 301, antidumping duty and the merchandise processing fee from the snapshot — and shows the landed cost with every step of the arithmetic.",
  dutyHint: "Amounts in USD. Results are estimates, not a customs ruling.",
  dutyFormLabel: "Import shipment details",
  dutyFieldOrigin: "Country of origin",
  dutyPlaceholderOrigin: "China",
  dutyFieldCode: "HTS code",
  dutyPlaceholderCode: "8517.62",
  dutyFieldValue: "Customs value",
  dutyPlaceholderValue: "10,000",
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
    "Landed cost is the customs value plus duty and fees. Every line below is part of it.",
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
    "The HTS code was not found in the snapshot. Use a code like 8517.62, or check it on the HTS lookup page.",
  dutyErrorFixValue:
    "Customs value must be a number greater than zero.",
  dutyErrorGeneric: "Check the highlighted field and try again.",
  dutyToastSaved: "Landed cost estimated. The breakdown is below the button.",

  // --- the HTS lookup (HtsPage) ---
  htsTitle: "HTS lookup",
  htsSearchLabel: "Search the US tariff schedule",
  htsSearchPlaceholder: "8517.62 or wireless",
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
