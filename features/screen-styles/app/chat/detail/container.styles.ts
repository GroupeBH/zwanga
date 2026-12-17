import { BorderRadius, Colors, FontSizes, FontWeights, Spacing } from "@/constants/styles";
import { CHAT_LIST_PADDING } from '@/features/messages/chatLayout';
import { StyleSheet } from "react-native";

export const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F4F1',
  },
  header: {
    backgroundColor: Colors.white,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.gray[200],
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.xs,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  avatar: {
    width: 40,
    height: 40,
    backgroundColor: '#FFE8DA',
    borderRadius: BorderRadius.full,
    marginRight: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: {
    fontSize: FontSizes.sm,
    fontWeight: FontWeights.bold,
    color: '#9C390C',
  },
  userDetails: {
    flex: 1,
    minWidth: 0,
  },
  userName: {
    fontWeight: FontWeights.bold,
    color: Colors.gray[800],
    fontSize: FontSizes.base,
    marginBottom: Spacing.xs,
  },
  userStatusText: {
    fontSize: FontSizes.xs,
    color: Colors.gray[600],
  },
  headerButton: {
    width: 44,
    height: 44,
    flexShrink: 0,
    backgroundColor: Colors.gray[100],
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Spacing.sm,
  },
  keyboardView: {
    flex: 1,
  },
  messagesContainer: {
    flex: 1,
  },
  messagesContent: {
    flexGrow: 1,
    paddingHorizontal: CHAT_LIST_PADDING,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  dateSeparator: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  dateBadge: {
    backgroundColor: '#EAE8E3',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
  },
  dateText: {
    fontSize: FontSizes.xs,
    color: Colors.gray[600],
  },
  messageRow: {
    width: '100%',
    marginBottom: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  messageRowMe: {
    justifyContent: 'flex-end',
  },
  messageRowOther: {
    justifyContent: 'flex-start',
  },
  messageTouchTarget: {
    minWidth: 0,
    flexShrink: 1,
  },
  messageBubble: {
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  messageBubbleMe: {
    backgroundColor: '#1E2A46',
    borderBottomRightRadius: 5,
  },
  messageBubbleOther: {
    backgroundColor: Colors.white,
    borderBottomLeftRadius: 5,
    borderWidth: 1,
    borderColor: '#E5E4E1',
  },
  messageText: {
    color: Colors.gray[800],
    fontSize: FontSizes.base,
    lineHeight: 23,
  },
  messageTextMe: {
    color: Colors.white,
  },
  messageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: Spacing.xs,
  },
  messageTime: {
    fontSize: FontSizes.xs,
    color: Colors.gray[600],
  },
  messageTimeMe: {
    color: '#D4DCEC',
  },
  checkIcon: {
    marginLeft: Spacing.xs,
  },
  inputContainer: {
    backgroundColor: Colors.white,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.gray[200],
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  inputWrapper: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.gray[100],
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.gray[200],
  },
  input: {
    minHeight: 48,
    maxHeight: 140,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: FontSizes.base,
    lineHeight: 23,
    color: Colors.gray[800],
  },
  sendButton: {
    width: 48,
    height: 48,
    flexShrink: 0,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Spacing.sm,
    backgroundColor: Colors.gray[100],
  },
  sendButtonActive: {
    backgroundColor: '#C7440A',
  },
  editBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#C7440A',
    paddingLeft: 10,
    marginBottom: 8,
  },
  editLabel: {
    flex: 1,
    fontSize: 14,
    color: Colors.gray[700],
  },
  cancelEditButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendError: {
    fontSize: 14,
    color: '#B42318',
    marginBottom: 8,
  },
  characterCount: {
    textAlign: 'right',
    color: Colors.gray[600],
    fontSize: 12,
    marginTop: 4,
  },
  emptyConversation: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: FontWeights.semibold,
    color: Colors.gray[800],
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: Colors.gray[600],
    textAlign: 'center',
  },
});
