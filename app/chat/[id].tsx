import { useChatSendMessage } from '../../hooks/chat/useChatSendMessage';
import { useChatMessageActions } from '../../hooks/chat/useChatMessageActions';
import { ChatMessageList } from '@/components/chat/ChatMessageList';
import { styles } from '../../features/screen-styles/app/chat/detail/index';
import { useDialog } from '@/components/ui/DialogProvider';
import { Colors } from '@/constants/styles';
import { useChatExit } from '@/hooks/chat/useChatExit';
import { useChatRealtime } from '@/hooks/chat/useChatRealtime';
import {
  useDeleteConversationMessageMutation,
  useEditConversationMessageMutation,
  useGetConversationMessagePagesInfiniteQuery,
  useGetConversationQuery,
  useMarkConversationAsReadMutation,
  useSendConversationMessageMutation,
} from '@/store/api/messageApi';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { selectUser } from '@/store/selectors';
import {
  markConversationMessagesRead,
  upsertConversation,
} from '@/store/slices/messagesSlice';
import { Message } from '@/types';
import { openWhatsApp } from '@/utils/phoneHelpers';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const { showDialog } = useDialog();
  const { id, title: initialTitle } = useLocalSearchParams<{ id?: string; title?: string }>();
  const conversationId = typeof id === 'string' ? id : '';
  const isScreenActive = useScreenIsActive();
  const { leaving, goBack, isCurrent } = useChatExit(conversationId, isScreenActive, router);
  const chatActive = isScreenActive && !leaving;
  const [message, setMessage] = useState('');
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const user = useAppSelector(selectUser);

  const { data: conversation, isLoading: conversationLoading, refetch: refetchConversation } = useGetConversationQuery(conversationId, {
    skip: !conversationId || !chatActive,
  });
  const { data: messagesData, isLoading: messagesLoading, refetch: refetchMessages,
    hasNextPage, fetchNextPage, isFetchingNextPage, isError: messagesError,
    hasPreviousPage, fetchPreviousPage, isFetchingPreviousPage, isFetching: messagesFetching,
  } = useGetConversationMessagePagesInfiniteQuery(
    { conversationId },
    { skip: !conversationId || !chatActive, refetchOnMountOrArgChange: 30, refetchOnReconnect: true },
  );
  const [sendMessageMutation, { isLoading: sending }] = useSendConversationMessageMutation();
  const [markConversationAsRead] = useMarkConversationAsReadMutation();
  const [editMessageMutation, { isLoading: editing }] = useEditConversationMessageMutation();
  const [deleteMessageMutation] = useDeleteConversationMessageMutation();

  const messages = useMemo(() => {
    const seen = new Set<string>();
    return (messagesData?.pages ?? []).flatMap(page => page.data).filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id); return true;
    });
  }, [messagesData]);
  const loadOlder = useCallback(() => {
    if (isCurrent() && hasNextPage && !messagesFetching) void fetchNextPage();
  }, [isCurrent, hasNextPage, messagesFetching, fetchNextPage]);
  const needsHeadReload = Boolean(messagesData?.pages[0]?.needsHeadReload);
  const loadNewer = useCallback(() => {
    if (!isCurrent() || messagesFetching) return;
    if (needsHeadReload) void refetchMessages();
    else if (hasPreviousPage) void fetchPreviousPage();
  }, [isCurrent, hasPreviousPage, messagesFetching, fetchPreviousPage, needsHeadReload, refetchMessages]);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    if (!isCurrent()) return;
    setRefreshing(true);
    try {
      await Promise.all([
        refetchConversation(),
        refetchMessages(),
      ]);
    } catch (error) {
      console.warn('Error refreshing chat data:', error);
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }, [refetchConversation, refetchMessages, isCurrent]);

  useEffect(() => { if (!chatActive) setRefreshing(false); }, [chatActive]);

  useEffect(() => {
    if (conversation && chatActive) {
      dispatch(upsertConversation(conversation));
    }
  }, [conversation, dispatch, chatActive]);

  useEffect(() => {
    if (conversationId && messagesData && chatActive) {
      dispatch(markConversationMessagesRead(conversationId));
    }
  }, [conversationId, dispatch, messagesData, chatActive]);

  useEffect(() => {
    if (conversationId && chatActive) {
      markConversationAsRead(conversationId);
    }
  }, [conversationId, chatActive, markConversationAsRead]);

  useChatRealtime({ enabled: chatActive, conversationId, bookingId: conversation?.bookingId,
    userId: user?.id, dispatch, isCurrent });

  const { handleSend, sendError, clearSendError } = useChatSendMessage({
    message,
    conversationId,
    sending: sending || editing,
    setMessage,
    editingMessageId,
    editMessageMutation,
    setEditingMessageId,
    dispatch,
    sendMessageMutation,
    conversation,
    isCurrent,
  });

  const counterpart = useMemo(() => {
    return conversation?.participants?.find((participant) => participant.userId !== user?.id)?.user;
  }, [conversation?.participants, user?.id]);

  const headerTitle =
    conversation?.title ||
    (counterpart ? `${counterpart.firstName ?? ''} ${counterpart.lastName ?? ''}`.trim() : initialTitle) ||
    'Conversation';
  const initials = headerTitle.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase();
  const busy = sending || editing;
  const canSend = Boolean(message.trim()) && !busy && chatActive;

  const { handleEditMessage, handleDeleteMessage } = useChatMessageActions({
    user,
    setEditingMessageId,
    setMessage,
    showDialog,
    deleteMessageMutation,
    conversationId,
    dispatch,
    isCurrent,
  });

  const onMessageActions = useCallback((msg: Message) => {
    if (!isCurrent() || busy || msg.senderId !== user?.id) return;
    showDialog({ title: 'Message', actions: [
      { label: 'Annuler', variant: 'ghost' },
      { label: 'Modifier', onPress: () => handleEditMessage(msg) },
      { label: 'Supprimer', variant: 'destructive', onPress: () => handleDeleteMessage(msg) },
    ] });
  }, [isCurrent, busy, user?.id, showDialog, handleEditMessage, handleDeleteMessage]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.headerContent}>
          <TouchableOpacity onPress={goBack} disabled={leaving} accessibilityRole="button" accessibilityLabel="Retour aux conversations" style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={Colors.gray[900]} />
          </TouchableOpacity>
          <View style={styles.userInfo}>
            <View style={styles.avatar} accessible={false}>
              <Text style={styles.avatarText} maxFontSizeMultiplier={1.5}>{initials}</Text>
            </View>
            <View style={styles.userDetails}>
              <Text style={styles.userName} numberOfLines={2} accessibilityLabel={headerTitle}>{headerTitle}</Text>
              <Text style={styles.userStatusText}>{conversationLoading ? 'Chargement…' : 'Messagerie Zwanga'}</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel="Contacter sur WhatsApp"
            disabled={!counterpart?.phone || !chatActive}
            onPress={async () => {
              if (isCurrent() && counterpart?.phone) {
                await openWhatsApp(counterpart.phone, (errorMsg) => {
                  if (!isCurrent()) return;
                  showDialog({
                    variant: 'danger',
                    title: 'Erreur',
                    message: errorMsg,
                  });
                });
              }
            }}
          >
            <Ionicons
              name="logo-whatsapp"
              size={20}
              color={counterpart?.phone ? '#25D366' : Colors.gray[400]}
            />
          </TouchableOpacity>

        </View>
      </View>

      <KeyboardAvoidingView
        enabled={chatActive}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
      >
        {chatActive && <ChatMessageList
          messages={messages} userId={user?.id} loading={messagesLoading}
          refreshing={refreshing} onRefresh={onRefresh} onMessageActions={onMessageActions}
          newestFirst hasOlder={hasNextPage} loadingOlder={isFetchingNextPage}
          hasNewer={hasPreviousPage || needsHeadReload} loadingNewer={isFetchingPreviousPage || (needsHeadReload && messagesFetching)} onLoadNewer={loadNewer}
          olderError={messagesError && Boolean(messagesData?.pages.length)} onLoadOlder={loadOlder} error={messagesError}
        />}

        <View style={[styles.inputContainer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
          {editingMessageId && <View style={styles.editBanner}>
            <Ionicons name="pencil-outline" size={18} color={Colors.gray[700]} />
            <Text style={styles.editLabel}>Modifier le message</Text>
            <TouchableOpacity style={styles.cancelEditButton} accessibilityRole="button"
              accessibilityLabel="Annuler la modification" disabled={busy || !chatActive}
              onPress={() => { if (isCurrent() && !busy) { setEditingMessageId(null); setMessage(''); clearSendError(); } }}>
              <Ionicons name="close" size={22} color={Colors.gray[700]} />
            </TouchableOpacity>
          </View>}
          {sendError && <Text style={styles.sendError} accessibilityRole="alert" accessibilityLiveRegion="polite">{sendError}</Text>}
          <View style={styles.inputRow}>
            <View style={styles.inputWrapper}>
              <TextInput
                editable={chatActive && !editing}
                accessibilityLabel={editingMessageId ? 'Modifier le message' : 'Votre message'}
                style={styles.input}
                placeholder="Votre message…"
                placeholderTextColor={Colors.gray[600]}
                value={message}
                onChangeText={setMessage}
                multiline
                scrollEnabled
                textAlignVertical="top"
                maxLength={500}
              />
            </View>

            <TouchableOpacity
              style={[styles.sendButton, (canSend || busy) && styles.sendButtonActive]}
              onPress={handleSend}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={editingMessageId ? 'Enregistrer la modification' : 'Envoyer le message'}
              accessibilityState={{ disabled: !canSend, busy }}
            >
              {busy ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
              <Ionicons
                name={editingMessageId ? 'checkmark' : 'arrow-up'}
                size={20}
                color={canSend ? Colors.white : Colors.gray[600]}
              />
              )}
            </TouchableOpacity>
          </View>
          {message.length >= 400 && <Text style={styles.characterCount}>{message.length}/500</Text>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
