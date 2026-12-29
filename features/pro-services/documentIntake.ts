import type { DocumentContractPreview, IntakeOptions, ProApplication } from '@/types/proServices';

const nonblank = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const MAX_AMOUNT = 1_000_000_000;
const MAX_FILES = 10;

export function readableContract(value: DocumentContractPreview | null | undefined): value is DocumentContractPreview {
  return !!value && typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest) &&
    Array.isArray(value.sections) && value.sections.length > 0 &&
    value.sections.every(section => nonblank(section?.title) && nonblank(section?.body));
}

// A broken publication must not silently switch the user back to an unsigned request.
export function validIntakePolicy(policy: IntakeOptions) {
  if (!policy || !nonblank(policy.version) || !Array.isArray(policy.prices) || !policy.prices.length ||
      ![policy.dossierRateBps, policy.creditRateBps, policy.taxRateBps]
        .every(rate => Number.isInteger(rate) && rate >= 0 && rate <= 10000)) return false;
  const seen = new Set<string>();
  for (const row of policy.prices) {
    if (!nonblank(row?.vehicle) || !nonblank(row.code) || !Number.isSafeInteger(row.amountMinor) ||
        row.amountMinor < 1 || row.amountMinor > MAX_AMOUNT || !Array.isArray(row.pieces) ||
        !row.pieces.length || row.pieces.length > MAX_FILES || !row.pieces.every(nonblank)) return false;
    const key = JSON.stringify([row.vehicle, row.code]);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// A previous pack is never a price source for a new signature. A supplement only
// includes the newly requested lines, even if old documents are no longer sold.
export function intakeApplication(form: ProApplication, fixed: string[] = []): ProApplication {
  const { documentVehicleType, documentPack, fullName, phone, vehicleDescription, plate, description } = form;
  return {
    documentVehicleType: documentVehicleType ?? documentPack?.code,
    fullName, phone, vehicleDescription, plate, description,
    documents: form.documents.filter(code => !fixed.includes(code)),
  };
}

export function priceSelection(options: IntakeOptions, app: ProApplication, requirePieces = true) {
  if (!validIntakePolicy(options) || !Array.isArray(app.documents) || !app.documents.every(nonblank) ||
      new Set(app.documents).size !== app.documents.length) return null;
  const rows = [...app.documents].sort().map(code =>
    options.prices.find(row => row.code === code && row.vehicle === app.documentVehicleType));
  if (!rows.length || rows.some(row => !row)) return null;
  const pieces = [...new Set(rows.flatMap(row => row!.pieces))];
  const base = rows.reduce((sum, row) => sum + row!.amountMinor, 0);
  if (base > MAX_AMOUNT || (requirePieces && (!pieces.length || pieces.length > MAX_FILES))) return null;
  const rate = (value: number, bps: number) => Math.floor((value * bps + 5000) / 10000);
  const charges = rate(base, options.dossierRateBps) + rate(base, options.creditRateBps);
  const fees = charges + rate(charges, options.taxRateBps);
  const total = base + fees;
  if (!Number.isSafeInteger(total) || total < 12 || total > MAX_AMOUNT) return null;
  return { rows: rows.map(row => row!), base, fees, total, pieces };
}
export const matchesSigner = (name: string, original: string, mention: string) => {
  const normalize = (value: string) => value.trim().replace(/ +/g, ' ').normalize('NFC').toLocaleLowerCase('fr');
  return !!name.trim() && normalize(name) === normalize(original) && mention.trim() === 'Lu et approuvé';
};
