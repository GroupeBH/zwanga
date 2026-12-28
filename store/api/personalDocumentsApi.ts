import { baseApi } from './baseApi';
export type PersonalDocument = {
  id: string;
  title: string;
  version: number;
  issuedAt: string;
  acceptance: boolean;
  openedAt: string | null;
  acceptedAt: string | null;
};
export type OpenDocument = PersonalDocument & { content: string; digest: string };
const root = '/pro-services/mine/documents';
export const myDocuments = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    personalDocumentList: builder.query<PersonalDocument[], { owner: string; page: number }>({
      query: ({ page }) => ({ url: root, params: { page } }),
      keepUnusedDataFor: 0,
    }),
    personalDocumentOpen: builder.mutation<OpenDocument, string>({
      query: (id) => ({ url: root + '/' + id + '/open', method: 'POST' }),
    }),
    personalDocumentAccept: builder.mutation<{ id: string }, { id: string; digest: string }>({
      query: ({ id, digest }) => ({
        url: root + '/' + id + '/accept',
        method: 'POST',
        body: { digest, approved: true },
      }),
    }),
    personalDocumentDownload: builder.mutation<{ base64: string }, string>({
      query: (id) => root + '/' + id + '/pdf',
    }),
  }),
});
