// The versioned HTS snapshot the site ships: 22k lines of the US Harmonized
// Tariff Schedule with the general / special / other rates, read from the
// official USITC export (lib/datasets/hts-rates.json). Both tools read it:
// the duty calculator resolves a code to its snapshot rate, and the HTS
// lookup searches the snapshot directly.
import raw from "./hts-rates.json";

export type HtsRateRecord = {
  code: string;
  description: string;
  unit: string;
  general: string;
  special: string;
  other: string;
};

export type HtsRatesDataset = {
  collection: string;
  observedAt: string;
  recordCount: number;
  records: HtsRateRecord[];
};

export const data = raw as unknown as HtsRatesDataset;
export default data;
