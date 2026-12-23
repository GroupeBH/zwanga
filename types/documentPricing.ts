import type { DocumentPackSelection } from './documentPacks';
export type DocumentVehicleType = DocumentPackSelection['code'];
export interface DocumentEstimateInput { documents: string[]; vehicleType?: DocumentVehicleType }
export interface DocumentPriceRange { minMinor: number; maxMinor: number }
export interface DocumentPrices {
  vehicleType?: DocumentVehicleType;
  version: number; indicative: true; currency: 'USD';
  items: { code: string; label: string; price: DocumentPriceRange | null }[];
}
export interface DocumentEstimate {
  /** Optional while the backend is being upgraded; same tariff version as totals. */
  items?: DocumentPrices['items'];
  vehicleType?: DocumentVehicleType;
  version: number; indicative: true; currency: 'USD'; months: 12;
  documents: string[]; complete: boolean; missingCodes: string[];
  knownDocuments: DocumentPriceRange | null;
  financedTotal: DocumentPriceRange | null;
}
