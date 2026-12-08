import type { Notification, NotificationsResponse, MarkNotificationsResponse } from '@/types';
import { baseApi } from './baseApi';
import type { BaseEndpointBuilder } from './types';
import { MAX_LIST_PAGES, NOTIFICATION_PAGE_SIZE } from './boundedListPages';
import { applyConfirmedNotificationChange, updateNotificationPages, type NotificationChange } from './notifications/confirmedChange';
import type { AppDispatch } from '@/store';
import { orderNotificationText } from '@/features/notifications/requestVisibility';

type ServerNotification = {
  id: string;
  userId: string | null;
  fcmToken: string;
  title: string;
  body: string;
  data: Record<string, any> | null;
  status: string;
  errorMessage: string | null;
  messageId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const mapServerNotificationToClient = (notification: ServerNotification): Notification => {
  return {
    id: notification.id,
    userId: notification.userId,
    fcmToken: notification.fcmToken,
    title: orderNotificationText(notification.title, notification.data),
    body: orderNotificationText(notification.body, notification.data),
    data: notification.data,
    status: notification.status as Notification['status'],
    errorMessage: notification.errorMessage,
    messageId: notification.messageId,
    isRead: notification.isRead,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
    updatedAt: notification.updatedAt,
  };
};

type GetNotificationsParams = {
  limit?: number;
  offset?: number;
};

type MarkNotificationsAsReadPayload = {
  notificationIds: string[];
};

// Refer to the injected API only when a mutation resolves, not during module initialization.
const applyNotificationChange = (dispatch: AppDispatch, queryFulfilled: Promise<unknown>, change: NotificationChange) =>
  applyConfirmedNotificationChange(queryFulfilled, () => {
    dispatch(notificationApi.util.updateQueryData('getNotificationPages', undefined, draft => updateNotificationPages(draft, change)));
  });

export const notificationApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (builder: BaseEndpointBuilder) => ({
    getNotificationPages: builder.infiniteQuery<NotificationsResponse, void, number>({
      keepUnusedDataFor: 30,
      infiniteQueryOptions: {
        initialPageParam: 0,
        maxPages: MAX_LIST_PAGES,
        refetchCachedPages: false,
        getPreviousPageParam: (_page, _pages, offset) => offset > 0 ? Math.max(0, offset - NOTIFICATION_PAGE_SIZE) : undefined,
        getNextPageParam: (lastPage, _pages, offset) => {
          const nextOffset = offset + lastPage.notifications.length;
          return lastPage.notifications.length > 0 && nextOffset < lastPage.total
            ? nextOffset : undefined;
        },
      },
      query: ({ pageParam }) => ({ url: '/notifications', params: { limit: NOTIFICATION_PAGE_SIZE, offset: pageParam } }),
      transformResponse: (response: { notifications: ServerNotification[]; total: number; unreadCount: number }) => ({
        ...response,
        notifications: response.notifications.map(mapServerNotificationToClient),
      }),
      providesTags: ['Notification'],
    }),
    // Récupérer toutes les notifications de l'utilisateur
    getNotifications: builder.query<NotificationsResponse, GetNotificationsParams | void>({
      query: (params) => {
        const searchParams = new URLSearchParams();
        if (params?.limit) {
          searchParams.append('limit', params.limit.toString());
        }
        if (params?.offset) {
          searchParams.append('offset', params.offset.toString());
        }
        const queryString = searchParams.toString();
        return `/notifications${queryString ? `?${queryString}` : ''}`;
      },
      transformResponse: (response: {
        notifications: ServerNotification[];
        total: number;
        unreadCount: number;
      }) => ({
        notifications: response.notifications.map(mapServerNotificationToClient),
        total: response.total,
        unreadCount: response.unreadCount,
      }),
      providesTags: (result) =>
        result
          ? [
              ...result.notifications.map(({ id }) => ({ type: 'Notification' as const, id })),
              'Notification',
            ]
          : ['Notification'],
    }),

    // Marquer des notifications comme lues
    markNotificationsAsRead: builder.mutation<MarkNotificationsResponse, MarkNotificationsAsReadPayload>({
      onQueryStarted: (payload, { dispatch, queryFulfilled }) => applyNotificationChange(dispatch, queryFulfilled, { ids: payload.notificationIds, read: true }),
      query: (payload) => ({
        url: '/notifications/mark-as-read',
        method: 'PUT',
        body: payload,
      }),
      // A failed acknowledgement must not trigger a GET -> acknowledgement loop.
      invalidatesTags: (_result, error) => error ? [] : ['Notification'],
    }),

    // Marquer toutes les notifications comme lues
    markAllNotificationsAsRead: builder.mutation<MarkNotificationsResponse, void>({
      onQueryStarted: (_payload, { dispatch, queryFulfilled }) => applyNotificationChange(dispatch, queryFulfilled, { read: true }),
      query: () => ({
        url: '/notifications/mark-all-as-read',
        method: 'PUT',
      }),
      invalidatesTags: ['Notification'],
    }),

    // Marquer des notifications comme non lues
    markNotificationsAsUnread: builder.mutation<MarkNotificationsResponse, MarkNotificationsAsReadPayload>({
      onQueryStarted: (payload, { dispatch, queryFulfilled }) => applyNotificationChange(dispatch, queryFulfilled, { ids: payload.notificationIds, read: false }),
      query: (payload) => ({
        url: '/notifications/mark-as-unread',
        method: 'PUT',
        body: payload,
      }),
      invalidatesTags: ['Notification'],
    }),

    // Désactiver des notifications (les retirer de la liste affichée)
    disableNotifications: builder.mutation<MarkNotificationsResponse, MarkNotificationsAsReadPayload>({
      onQueryStarted: (payload, { dispatch, queryFulfilled }) => applyNotificationChange(dispatch, queryFulfilled, { ids: payload.notificationIds, remove: true }),
      query: (payload) => ({
        url: '/notifications/disable',
        method: 'PUT',
        body: payload,
      }),
      invalidatesTags: ['Notification'],
    }),

    // Réactiver des notifications (les remettre dans la liste affichée)
    enableNotifications: builder.mutation<MarkNotificationsResponse, MarkNotificationsAsReadPayload>({
      query: (payload) => ({
        url: '/notifications/enable',
        method: 'PUT',
        body: payload,
      }),
      invalidatesTags: ['Notification'],
    }),
  }),
});

export const {
  useGetNotificationPagesInfiniteQuery,
  useGetNotificationsQuery,
  useMarkNotificationsAsReadMutation,
  useMarkAllNotificationsAsReadMutation,
  useMarkNotificationsAsUnreadMutation,
  useDisableNotificationsMutation,
  useEnableNotificationsMutation,
} = notificationApi;


