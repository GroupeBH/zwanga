import { useGetMyDriverSettlementQuery } from '@/store/api/driverSettlementsApi';
import { useDisplayReadsEnabled } from '@/hooks/useDisplayReads';

/** Prime driver earnings only; passenger Home no longer displays favorite shortcuts. */
export function useHomeSupportingData({ active, isDriver, driverAccount = isDriver }: {
  active: boolean; isDriver: boolean; driverAccount?: boolean;
}) {
  const enabled = useDisplayReadsEnabled(active);
  const earnings = useGetMyDriverSettlementQuery(undefined, {
    skip: !enabled || !isDriver || !driverAccount, refetchOnMountOrArgChange: 60,
  });
  return !isDriver || !driverAccount || earnings.isSuccess || earnings.isError;
}
