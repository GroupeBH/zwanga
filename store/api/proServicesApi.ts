import { baseApi } from "./baseApi";
import { successfulResponse, validCatalogue, validCurrentDocuments, validIdentitySource } from '@/utils/proServiceResponses';
import type { BaseEndpointBuilder } from "./types";
import type { DocumentPackEstimate } from '@/types/documentPacks';
import type { DocumentPrices, DocumentEstimate, DocumentEstimateInput, DocumentVehicleType } from '@/types/documentPricing';
import type {
  ProApplication,
  ProCase,
  ProCaseRow,
  ProOffering,
  ServiceCode,
  CurrentDocumentCase,
  ContractProfile,
  IntakeRevision,
  DocumentContractPreview,
  DocumentIdentity,
} from "@/types/proServices";

export function callbackBody(application: ProApplication, submissionKey: string, identity: DocumentIdentity,
  revision?: { id: string; expectedUpdatedAt: string }) {
  const body = new FormData();
  body.append('data', JSON.stringify({ application, submissionKey, contactConsent: true, source: identity.source, revision }));
  if (identity.source === 'upload') {
    body.append('identity', { uri: identity.uri, name: 'identity.jpg', type: 'image/jpeg' } as any);
  }
  return { url: '/pro-services/mine/document-callback', method: 'POST', body, timeout: 90000 };
}

export const proServicesApi = baseApi.injectEndpoints({
  endpoints: (builder: BaseEndpointBuilder) => ({
    getDocumentIdentity: builder.query<{ source: DocumentIdentity['source'] }, { account?: string; caseId?: string }>({
      query: ({ caseId }) => ({ url: '/pro-services/mine/document-identity', params: caseId ? { caseId } : undefined,
        timeout: 15000, validateStatus: successfulResponse(validIdentitySource) }),
      keepUnusedDataFor: 0,
    }),
    getDocumentPrices: builder.query<DocumentPrices, DocumentVehicleType | void>({
      query: vehicleType => ({ url: '/pro-services/document-prices', params: vehicleType ? { vehicleType } : undefined }),
      providesTags: [{ type: 'ProServices', id: 'PACKS' }],
    }),
    getDocumentEstimate: builder.query<DocumentEstimate, DocumentEstimateInput>({
      query: body => ({ url: '/pro-services/document-estimate', method: 'POST', body, timeout: 15000 }),
      providesTags: [{ type: 'ProServices', id: 'PACKS' }],
    }),
    getDocumentPacks: builder.query<{ version: number; items: DocumentPackEstimate[] }, void>({
      query: () => '/pro-services/document-packs',
      providesTags: [{ type: 'ProServices', id: 'PACKS' }],
    }),
    getProOfferings: builder.query<ProOffering[], void>({
      query: () => ({ url: "/pro-services/catalogue", validateStatus: successfulResponse(validCatalogue) }),
      providesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    getMyProCases: builder.query<
      { items: ProCaseRow[]; nextCursor: string | null },
      string | void
    >({
      query: (cursor) => ({
        url: "/pro-services/mine",
        params: cursor ? { cursor } : undefined,
      }),
      providesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    getProCase: builder.query<ProCase, string>({
      query: (id) => `/pro-services/mine/${encodeURIComponent(id)}`,
      providesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    getCurrentDocumentCase: builder.query<CurrentDocumentCase, void>({
      query: () => ({ url: "/pro-services/mine/current-documents", validateStatus: successfulResponse(validCurrentDocuments) }),
      providesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    updateDocumentCase: builder.mutation<{ id: string }, {
      id: string; mutationId: string; expectedUpdatedAt: string;
      identity?: DocumentIdentity;
      contactConsent: true; application: ProApplication;
    }>({
      query: ({ id, identity, ...body }) => identity ? callbackBody(body.application, body.mutationId, identity,
        { id, expectedUpdatedAt: body.expectedUpdatedAt }) : ({
        url: `/pro-services/mine/${encodeURIComponent(id)}`,
        method: "PATCH", body, timeout: 15000,
      }),
      invalidatesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    createProCase: builder.mutation<
      { id: string },
      {
        serviceCode: ServiceCode;
        submissionKey: string;
        identity?: DocumentIdentity;
        contactConsent: true;
        application: ProApplication;
      }
    >({
      query: ({ identity, ...body }) => identity ? callbackBody(body.application, body.submissionKey, identity) : ({
        url: "/pro-services/applications",
        method: "POST",
        body,
        timeout: 15000,
      }),
      invalidatesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    previewIntake: builder.mutation<DocumentContractPreview & { requiredPieces: string[] }, {
      revision?: IntakeRevision; version: string; submissionKey: string; contactConsent: true; application: ProApplication; profile: ContractProfile;
    }>({
      query: body => ({ url: '/pro-services/mine/document-intake/preview', method: 'POST', body, timeout: 15000 }),
    }),
    signIntake: builder.mutation<{ id: string }, FormData>({
      query: body => ({ url: '/pro-services/mine/document-intake', method: 'POST', body, timeout: 90000 }),
      invalidatesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    respondAppointment: builder.mutation<{ id: string }, { id: string; slotId: string; answer: 'confirmed' | 'reschedule' }>({
      query: ({ id, ...body }) => ({ url: `/pro-services/mine/${encodeURIComponent(id)}/appointment`, method: 'POST', body }),
      invalidatesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    previewDocumentContract: builder.mutation<DocumentContractPreview, { id: string; quoteVersion: number; profile: ContractProfile }>({
      query: ({ id, ...body }) => ({
        url: `/pro-services/mine/${encodeURIComponent(id)}/contract-preview`, method: 'POST', body, timeout: 15000,
      }),
    }),
    acceptProQuote: builder.mutation<
      { id: string },
      { id: string; quoteVersion: number; consent: true; agreement?: {
        profile: ContractProfile; digest: string; informationConfirmed: true; mandateReviewed: true;
      } }
    >({
      query: ({ id, ...body }) => ({
        url: `/pro-services/mine/${encodeURIComponent(id)}/accept`,
        method: "POST",
        body,
        timeout: 15000,
      }),
      invalidatesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
    cancelProCase: builder.mutation<{ id: string }, string>({
      query: (id) => ({
        url: `/pro-services/mine/${encodeURIComponent(id)}/cancel`,
        method: "POST",
        timeout: 15000,
      }),
      invalidatesTags: [{ type: 'ProServices', id: 'DOCUMENTS' }],
    }),
  }),
});
export const {
  useGetDocumentIdentityQuery,
  useGetDocumentPricesQuery,
  useGetDocumentEstimateQuery,
  useGetDocumentPacksQuery,
  useGetProOfferingsQuery,
  useGetMyProCasesQuery,
  useGetProCaseQuery,
  useGetCurrentDocumentCaseQuery,
  useLazyGetCurrentDocumentCaseQuery,
  useUpdateDocumentCaseMutation,
  useCreateProCaseMutation,
  useAcceptProQuoteMutation,
  usePreviewDocumentContractMutation,
  useCancelProCaseMutation,
  usePreviewIntakeMutation, useSignIntakeMutation, useRespondAppointmentMutation,
} = proServicesApi;
