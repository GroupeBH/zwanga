import { useGetDocumentEstimateQuery } from '@/store/api/proServicesApi';
import { displayReadOptions, useDisplayReadsEnabled, useDisplayRefetch } from '@/hooks/useDisplayReads';
import { documentsToEstimate } from './documentPricing';
import type { DocumentVehicleType } from '@/types/documentPricing';

export function useDocumentEstimate({ documents, fixedDocuments, additionsOnly, active, vehicleType }: {
  documents: string[]; fixedDocuments: string[]; additionsOnly: boolean; active: boolean;
  vehicleType?: DocumentVehicleType;
}) {
  const selected = documentsToEstimate(documents, fixedDocuments, additionsOnly);
  const scope = `${vehicleType ?? 'all'}:${selected.join('|')}`;
  const enabled = useDisplayReadsEnabled(active && selected.length > 0);
  const query = useGetDocumentEstimateQuery({ documents: selected, ...(vehicleType ? { vehicleType } : {}) }, displayReadOptions(enabled));
  const retry = useDisplayRefetch(enabled, scope, query.refetch);
  // Never reuse data from the previous selection, an offline cache or a failed refresh.
  const estimate = enabled && !query.isError && !query.isFetching &&
    Array.isArray(query.currentData?.documents) && Array.isArray(query.currentData?.missingCodes) &&
    query.currentData.vehicleType === vehicleType && query.currentData.documents.join('|') === selected.join('|') ? query.currentData : undefined;
  return {
    selected, estimate, enabled, fetching: !!query.isFetching, failed: !!query.isError,
    retry: () => { if (!query.isFetching) void retry(); },
  };
}
