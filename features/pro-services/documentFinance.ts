import type { ProCase, ProQuote } from '@/types/proServices';
import type { DocumentEstimate } from '@/types/documentPricing';

export function estimatedMonthly(estimate: DocumentEstimate) {
  const range = estimate.financedTotal;
  if (!estimate.complete || estimate.months !== 12 || !range ||
    !Number.isSafeInteger(range.minMinor) || !Number.isSafeInteger(range.maxMinor) ||
    range.minMinor < 0 || range.maxMinor < range.minMinor) return null;
  // An indicative range only. The accepted schedule, including rounding, remains authoritative.
  return { minMinor: Math.floor(range.minMinor / 12), maxMinor: Math.ceil(range.maxMinor / 12) };
}

export function scheduleLabel(lines: ProQuote['installments']) {
  if (!lines.length) return 'Paiement en une fois';
  if (lines.length === 1) return '1 échéance';
  const dates = lines.map(line => new Date(line.dueDate));
  if (dates.some(date => !Number.isFinite(date.getTime()))) return 'Échéancier personnalisé';
  const day = (date: Date) => Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  if (dates.every((date, i) => i === 0 || day(date) - day(dates[i - 1]) === 7 * 86400000)) return `${lines.length} échéances hebdomadaires`;
  const first = dates[0];
  if (dates.every((date, i) => {
    const month = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1));
    const lastDay = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    return day(date) === Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), Math.min(first.getUTCDate(), lastDay));
  })) return `${lines.length} mensualités`;
  return `${lines.length} échéances · dates personnalisées`;
}

export function documentFinanceState(item: ProCase, now = Date.now()) {
  const q = item.quote;
  if (!q) return { kind: 'estimate' as const };
  if (!item.acceptedAt) return { kind: item.status !== 'quoted' ? 'obsolete' as const :
    Date.parse(q.validUntil) <= now ? 'expired' as const : 'proposed' as const };
  const f = item.finances;
  const depositRemaining = Math.max(0, q.depositMinor - f.depositPaidMinor);
  if (depositRemaining > 0) return { kind: 'deposit' as const, amount: depositRemaining };
  const principal = q.totalMinor - q.depositMinor;
  if (principal > 0 && f.fundedMinor === 0) return { kind: 'awaiting_funding' as const };
  if (principal === 0 || (f.fundedMinor > 0 && f.balanceMinor === 0)) return { kind: 'settled' as const };
  const next = [...f.installments].filter(line => line.remainingMinor > 0).sort((a, b) => Date.parse(a.dueDate) - Date.parse(b.dueDate))[0];
  // Due dates are calendar days; do not flag an installment late during its due day.
  return { kind: 'repaying' as const, next, overdue: !!next && next.dueDate.slice(0, 10) < new Date(now).toISOString().slice(0, 10) };
}
