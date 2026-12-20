import {
  CreateEmergencyContactPayload,
  UpdateEmergencyContactPayload,
  CreateSafetyAlertPayload,
} from './contracts';
import { mapServerEmergencyContact, mapServerSafetyAlert } from './safetyMapper';
import {
  ServerEmergencyContact,
  ServerSafetyAlert,
} from './serverTypes';
import type {
  EmergencyContact,
  SafetyAlert,
} from '@/types';
import type { BaseEndpointBuilder } from '../types';

export function buildCreateEmergencyContactEndpoints(builder: BaseEndpointBuilder) {
  return {
// ==================== Emergency Contacts ====================

    // Créer un contact d'urgence
    createEmergencyContact: builder.mutation<EmergencyContact, CreateEmergencyContactPayload>({
      query: (payload: CreateEmergencyContactPayload) => ({
        url: '/safety/emergency-contacts',
        method: 'POST',
        body: payload,
      }),
      transformResponse: (response: ServerEmergencyContact) => mapServerEmergencyContact(response),
      invalidatesTags: ['EmergencyContact'],
    }),
// Récupérer tous les contacts d'urgence
    getEmergencyContacts: builder.query<EmergencyContact[], void>({
      query: () => '/safety/emergency-contacts',
      transformResponse: (response: ServerEmergencyContact[]) =>
        response.map(mapServerEmergencyContact),
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ id }) => ({ type: 'EmergencyContact' as const, id })),
              'EmergencyContact',
            ]
          : ['EmergencyContact'],
    }),
// Mettre à jour un contact d'urgence
    updateEmergencyContact: builder.mutation<
      EmergencyContact,
      { id: string; payload: UpdateEmergencyContactPayload }
    >({
      query: ({ id, payload }: { id: string; payload: UpdateEmergencyContactPayload }) => ({
        url: `/safety/emergency-contacts/${id}`,
        method: 'PUT',
        body: payload,
      }),
      transformResponse: (response: ServerEmergencyContact) => mapServerEmergencyContact(response),
      invalidatesTags: (_result, _error, { id }) => [{ type: 'EmergencyContact', id }],
    }),
// Supprimer un contact d'urgence
    deleteEmergencyContact: builder.mutation<void, string>({
      query: (id: string) => ({
        url: `/safety/emergency-contacts/${id}`,
        method: 'DELETE',
      }),
      invalidatesTags: (_result, _error, id) => [{ type: 'EmergencyContact', id }],
    }),
// ==================== Safety Alerts ====================

    // Créer une alerte de sécurité
    createSafetyAlert: builder.mutation<SafetyAlert, CreateSafetyAlertPayload>({
      query: (payload: CreateSafetyAlertPayload) => ({
        url: '/safety/alerts',
        method: 'POST',
        body: payload,
      }),
      transformResponse: (response: ServerSafetyAlert) => mapServerSafetyAlert(response),
      invalidatesTags: ['SafetyAlert'],
    })
  };
}
