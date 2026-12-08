import { baseApi } from './baseApi';
export type ProfessionalCard = {
  cardId: string | null; valid: boolean; firstName: string; lastName: string; photoUrl: string | null;
  role: 'DRIVER'; organization: string; issuanceStatus: 'DRAFT' | 'ACTIVE' | 'REVOKED';
  accountActive: boolean; administrationManaged: true; updatedAt: string | null;
};
const professionalCardApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    getProfessionalCard: builder.query<ProfessionalCard, string>({
      // Key the cache by the signed-in user, while ownership is enforced by /me.
      query: () => '/users/me/professional-card',
      keepUnusedDataFor: 0,
    }),
  }),
});
export const { useGetProfessionalCardQuery } = professionalCardApi;
