import { useRef, useState } from 'react';
import type { ProOffering } from '@/types/proServices';

// Require an explicit choice for this vehicle and catalogue, including on edit.
export function useDocumentReview(options: ProOffering['documentOptions'], context: string, enabled: boolean) {
  const key = JSON.stringify([context, options.map(doc => doc.code)]);
  const [reviewed, setReviewed] = useState('');
  const latest = useRef({ key, enabled });
  latest.current = { key, enabled };
  return { reviewed: key === reviewed, confirm: () => {
    if (!latest.current.enabled || latest.current.key !== key) return false;
    setReviewed(key);
    return true;
  } };
}
