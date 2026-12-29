import type { InstalledApp } from '@/features/app-updates/updatePolicy';
import { getAnnouncementIdentity, nextAnnouncementSequence } from '@/services/installationAnnouncements';
import { envConfig } from '@/config/env';
import { baseApi, baseQueryWithReauth, publicBaseQuery } from './baseApi';

export const retentionEnabled = process.env.EXPO_PUBLIC_RETENTION_ENABLED === 'true';
export type Channel = 'sms' | 'whatsapp';
type Preferences = Record<Channel, boolean> & {
  versions: Partial<Record<Channel, number>>;
  verified: boolean;
  excluded: boolean;
};
const preferences = '/mobile/retention/preferences';
const api = baseApi.injectEndpoints({ endpoints: builder => ({
  recordMobileContact: builder.mutation<{ changed: boolean }, { installed: InstalledApp; signedIn: boolean }>({
    async queryFn({ installed, signedIn }, api, extra) {
      try {
        const sequence = await nextAnnouncementSequence();
        const { id, secret } = await getAnnouncementIdentity();
        if (api.signal.aborted) return { error: { status: 'CUSTOM_ERROR', error: 'Session terminée' } };
        const query = signedIn ? baseQueryWithReauth : publicBaseQuery;
        const result = await query({
          url: '/mobile/retention/' + (signedIn ? 'contact' : 'anonymous'), method: 'PUT',
          headers: { 'x-installation-secret': secret }, timeout: 9000,
          body: { ...installed, id, sequence, environment: envConfig.env },
        }, api, extra);
        return result.error ? { error: result.error } : { data: result.data as { changed: boolean } };
      } catch { return { error: { status: 'CUSTOM_ERROR', error: 'Installation indisponible' } }; }
    },
  }),
  retentionPreferences: builder.query<Preferences, string>({
    query: () => preferences, keepUnusedDataFor: 0,
  }),
  saveRetentionPreference: builder.mutation<Preferences, { channel: Channel; accepted: boolean; version: number }>({
    query: body => ({ url: preferences, method: 'PUT', body }),
  }),
}) });
export const { useRecordMobileContactMutation, useRetentionPreferencesQuery, useSaveRetentionPreferenceMutation } = api;
