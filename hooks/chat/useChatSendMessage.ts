import { trackEvent } from '@/services/analytics';
import {
  useEditConversationMessageMutation,
  useSendConversationMessageMutation,
} from '@/store/api/messageApi';
import { updateMessageCache } from '@/store/api/messages/updateMessageCache';
import { useAppDispatch } from '@/store/hooks';
import { addMessage as addMessageAction } from '@/store/slices/messagesSlice';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Conversation } from '@/types';

interface Params {
  message: string;
  conversationId: string;
  sending: boolean;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  editingMessageId: string | null;
  editMessageMutation: ReturnType<typeof useEditConversationMessageMutation>[0];
  setEditingMessageId: React.Dispatch<React.SetStateAction<string | null>>;
  dispatch: ReturnType<typeof useAppDispatch>;
  sendMessageMutation: ReturnType<typeof useSendConversationMessageMutation>[0];
  conversation: Conversation | undefined;
  isCurrent: () => boolean;
}

export function useChatSendMessage({
  message,
  conversationId,
  sending,
  setMessage,
  editingMessageId,
  editMessageMutation,
  setEditingMessageId,
  dispatch,
  sendMessageMutation,
  conversation,
  isCurrent,
}: Params) {
  const session = useMemo(() => ({ conversationId, busy: false, mounted: true }), [conversationId]);
  const [failure, setFailure] = useState<{ conversationId: string; message: string } | null>(null);
  const clearSendError = useCallback(() => setFailure(null), []);
  useEffect(() => {
    session.mounted = true;
    return () => { session.mounted = false; };
  }, [session]);
  const canUpdate = () => session.mounted && isCurrent();
  const handleSend = async () => {
    if (!message.trim() || !conversationId || sending || session.busy || !canUpdate()) {
      return;
    }

    const content = message.trim();
    session.busy = true;
    setFailure(null);
    setMessage('');

    // Mode édition
    if (editingMessageId) {
      try {
        const updated = await editMessageMutation({ messageId: editingMessageId, content, conversationId }).unwrap();
        if (canUpdate()) setEditingMessageId(null);
        updateMessageCache(dispatch, conversationId, { message: updated, editOnly: true });
      } catch (error) {
        console.warn('Erreur lors de la modification du message:', error);
        if (canUpdate()) {
          setMessage(current => current || content);
          setFailure({ conversationId, message: 'Modification non enregistrée. Réessayez.' });
        }
      } finally {
        session.busy = false;
      }
      return;
    }

    // Mode envoi normal
    try {
      const saved = await sendMessageMutation({ conversationId, content }).unwrap();
      void trackEvent('message_sent', {
        conversation_id: conversationId,
        has_booking: Boolean(conversation?.bookingId),
        content_length: content.length,
      });
      updateMessageCache(dispatch, conversationId, { message: saved });
      dispatch(
        addMessageAction({
          conversationId,
          message: saved,
          isMine: true,
        }),
      );
    } catch (error) {
      console.warn('Erreur lors de l\'envoi du message:', error);
      if (canUpdate()) {
        setMessage(current => current || content);
        setFailure({ conversationId, message: 'Échec de l’envoi. Vérifiez votre connexion puis réessayez.' });
      }
    } finally {
      session.busy = false;
    }
  };

  return {
    handleSend,
    clearSendError,
    sendError: failure?.conversationId === conversationId ? failure.message : null,
  };
}
