import type { Attachment } from "@lumio/shared";
import { create } from "zustand";

/** A message being sent: shown right away, replaced by the stored one when it arrives. */
export type PendingMessage = {
  clientId: string;
  conversationId: string;
  parentId: string | null;
  body: string;
  mentions: Array<{ id: string; name: string }>;
  attachments: Attachment[];
  createdAt: string;
  failed: boolean;
};

const TYPING_SHOWN_MS = 4000;

type ChatState = {
  /** Conversations currently on screen (route view and in-call panel); they do not count as unread. */
  visible: Record<string, number>;
  /** conversationId -> userId -> time the typing notice expires. */
  typing: Record<string, Record<string, number>>;
  pending: PendingMessage[];
  show: (conversationId: string) => () => void;
  setTyping: (conversationId: string, userId: string) => void;
  clearTyping: (conversationId: string, userId: string) => void;
  addPending: (message: PendingMessage) => void;
  resolvePending: (clientId: string) => void;
  failPending: (clientId: string) => void;
  retryPending: (clientId: string) => void;
};

export const useChatStore = create<ChatState>((set) => ({
  visible: {},
  typing: {},
  pending: [],
  show: (conversationId) => {
    set((state) => ({ visible: { ...state.visible, [conversationId]: (state.visible[conversationId] ?? 0) + 1 } }));
    return () =>
      set((state) => {
        const count = (state.visible[conversationId] ?? 1) - 1;
        const visible = { ...state.visible };
        if (count <= 0) {
          delete visible[conversationId];
        } else {
          visible[conversationId] = count;
        }
        return { visible };
      });
  },
  setTyping: (conversationId, userId) =>
    set((state) => ({
      typing: { ...state.typing, [conversationId]: { ...state.typing[conversationId], [userId]: Date.now() + TYPING_SHOWN_MS } },
    })),
  clearTyping: (conversationId, userId) =>
    set((state) => {
      const current = { ...state.typing[conversationId] };
      delete current[userId];
      return { typing: { ...state.typing, [conversationId]: current } };
    }),
  addPending: (message) => set((state) => ({ pending: [...state.pending, message] })),
  resolvePending: (clientId) => set((state) => ({ pending: state.pending.filter((entry) => entry.clientId !== clientId) })),
  failPending: (clientId) =>
    set((state) => ({ pending: state.pending.map((entry) => (entry.clientId === clientId ? { ...entry, failed: true } : entry)) })),
  retryPending: (clientId) =>
    set((state) => ({ pending: state.pending.map((entry) => (entry.clientId === clientId ? { ...entry, failed: false } : entry)) })),
}));

export function isConversationVisible(conversationId: string): boolean {
  return (useChatStore.getState().visible[conversationId] ?? 0) > 0 && document.visibilityState === "visible";
}
