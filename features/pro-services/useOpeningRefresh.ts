import { useState } from 'react';

type QueryState = { isFetching: boolean; isSuccess: boolean; requestId?: string };

/** Only for queries that refetch on mount. RTK may return the previous success
 * for one render before dispatching the new request. Do not freeze it as the
 * policy or dossier for a new form. An already running request is shared. */
export function useOpeningRefresh(query: QueryState, refresh = true) {
  const [previousId] = useState(() =>
    refresh && query.isSuccess && !query.isFetching ? query.requestId : undefined);
  return query.isFetching || (!!previousId && query.isSuccess && previousId === query.requestId);
}
