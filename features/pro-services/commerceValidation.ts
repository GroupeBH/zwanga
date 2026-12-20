import type { CommerceProduct, CommerceQuote } from '@/types/commerce';

const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const amount = (value: unknown) => typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value));

// RTK Query types alone cannot validate an older or incomplete server response.
export function canShowProduct(p: CommerceProduct) {
  const prices = p?.prices;
  return text(p?.id) && text(p.name) && text(p.kind) && typeof p.description === 'string' &&
    !!p.details && (p.details.imageUrl == null || typeof p.details.imageUrl === 'string') &&
    amount(prices?.cashTotalMinor) && amount(prices.creditTotalMinor) && amount(prices.cashSavingMinor) &&
    Number(prices.creditTotalMinor) - Number(prices.cashTotalMinor) === Number(prices.cashSavingMinor);
}

export function canChooseProduct(p: CommerceProduct, id: string) {
  if (!canShowProduct(p) || p.id !== id || p.currency !== 'CDF' || !Number.isSafeInteger(p.revision)) return false;
  const { details, prices, repayment } = p;
  const plans = prices.plans;
  const evidence = details.requiredEvidence;
  return amount(prices.depositMinor) && Array.isArray(plans) && plans.length > 0 &&
    plans.every(plan => text(plan?.id) && ['week', 'month'].includes(plan.period) &&
      Number.isSafeInteger(plan.count) && plan.count > 0) &&
    new Set(plans.map(plan => plan.id)).size === plans.length &&
    Array.isArray(evidence) && evidence.every(text) && new Set(evidence).size === evidence.length &&
    Number.isSafeInteger(details.processingDays) && details.processingDays >= 0 &&
    [details.warranty, details.specifications, p.delivery, p.terms].every(v => v == null || typeof v === 'string') &&
    (repayment == null || (Number.isFinite(repayment.netIncomeBps) && amount(repayment.fixedPerTripMinor)));
}

export function matchesCommerceQuote(
  q: CommerceQuote, p: CommerceProduct, mode: CommerceQuote['mode'], selectedPlan?: string,
) {
  if (!q || q.productId !== p.id || q.revision !== p.revision || q.mode !== mode || !text(q.quoteHash)) return false;
  const credit = mode === 'credit';
  const plan = credit ? p.prices.plans.find(entry => entry.id === selectedPlan) : undefined;
  if (credit && !plan) return false;
  const amounts = q.installmentAmountsMinor;
  if (q.planId !== (plan?.id ?? null) || q.installments !== (plan?.count ?? 1) ||
      q.period !== (plan?.period ?? 'month') || !Array.isArray(amounts) ||
      amounts.length !== q.installments || !amounts.every(amount)) return false;
  const total = credit ? p.prices.creditTotalMinor : p.prices.cashTotalMinor;
  const deposit = credit ? p.prices.depositMinor : '0';
  return q.totalMinor === total && q.depositMinor === deposit &&
    q.beforeDeliveryMinor === (deposit === '0' ? amounts[0] : deposit) &&
    amounts.reduce((sum, v) => sum + Number(v), Number(deposit)) === Number(total);
}
