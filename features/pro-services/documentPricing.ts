import type { DocumentPriceRange } from '@/types/documentPricing';
import { packAmount } from './DocumentPackSummary';

export function documentPriceLabel(price: DocumentPriceRange | null | undefined) {
  if (!price || !Number.isSafeInteger(price.minMinor) || !Number.isSafeInteger(price.maxMinor) ||
      price.minMinor < 0 || price.maxMinor < price.minMinor) return 'À confirmer';
  return price.minMinor === price.maxMinor ? packAmount(price.minMinor)
    : `${packAmount(price.minMinor).replace(' USD', '')} – ${packAmount(price.maxMinor)}`;
}

export function documentsToEstimate(documents: string[], fixedDocuments: string[], additionsOnly: boolean) {
  return [...new Set(documents.filter(code => !additionsOnly || !fixedDocuments.includes(code)))].sort();
}
