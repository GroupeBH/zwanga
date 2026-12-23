export const CHAT_LIST_PADDING = 16;

/** Resolve against the list viewport, never an auto-sized parent bubble. */
export function chatBubbleMaxWidth(viewportWidth: number, fontScale: number): number {
  const available = Math.max(0, viewportWidth - CHAT_LIST_PADDING * 2);
  return Math.floor(Math.min(600, available * (fontScale >= 1.4 ? 0.96 : 0.88)));
}
