export interface DocumentPackSelection { code: 'moto' | 'private-car' | 'taxi' | 'minibus'; version: number }
export interface DocumentPackEstimate extends DocumentPackSelection {
  name: string;
  indicative: true;
  currency: 'USD';
  months: 12;
  documents: { code: string; label: string; note: string }[];
  capitalMinor: number;
  dossierFeeMinor: number;
  creditFeeMinor: number;
  taxMinor: number;
  roundingMinor: number;
  totalMinor: number;
  installments: number[];
  dossierRateBps: number;
  creditRateBps: number;
  taxRateBps: number;
  exchangeRateMinor: number;
}
