import type { Attachment, ConversationDetail, ConversationSummary, Message, MessagePage } from "@lumio/shared";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";

/** Query keys. Message caches are per conversation, per timeline (main or a thread) and per anchor. */
export const chatKeys = {
  conversations: ["conversations"] as const,
  detail: (id: string) => ["conversation", id] as const,
  messages: (id: string) => ["messages", id] as const,
  threadParent: (id: string, thread: string) => ["thread-parent", id, thread] as const,
  timeline: (id: string, thread: string | null, anchor: string | null) =>
    ["messages", id, thread ?? "main", anchor ?? "latest"] as const,
};

/** Where a page of messages was loaded from; drives fetching older and newer pages. */
export type PageParam = { before?: string; after?: string; around?: string } | undefined;
export type Timeline = InfiniteData<MessagePage, PageParam>;

export async function fetchConversations(): Promise<ConversationSummary[]> {
  return (await api<{ conversations: ConversationSummary[] }>("/conversations")).conversations;
}

export async function fetchDetail(id: string): Promise<ConversationDetail> {
  return api<ConversationDetail>(`/conversations/${id}`);
}

export async function fetchPage(id: string, thread: string | null, param: PageParam): Promise<MessagePage> {
  const query = new URLSearchParams({ limit: "40" });
  if (thread) query.set("thread", thread);
  if (param?.before) query.set("before", param.before);
  if (param?.after) query.set("after", param.after);
  if (param?.around) query.set("around", param.around);
  return api<MessagePage>(`/conversations/${id}/messages?${query.toString()}`);
}

export async function sendMessage(
  conversationId: string,
  input: { body: string; parentId?: string; attachmentIds: string[]; clientId: string },
): Promise<Message> {
  const response = await api<{ message: Message }>(`/conversations/${conversationId}/messages`, { method: "POST", body: input });
  return response.message;
}

export async function markRead(conversationId: string): Promise<void> {
  await api(`/conversations/${conversationId}/read`, { method: "POST" });
}

export async function toggleReaction(messageId: string, emoji: string, on: boolean): Promise<void> {
  await api(`/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`, { method: on ? "PUT" : "DELETE" });
}

export async function editMessage(messageId: string, body: string): Promise<void> {
  await api(`/messages/${messageId}`, { method: "PATCH", body: { body } });
}

export async function deleteMessage(messageId: string): Promise<void> {
  await api(`/messages/${messageId}`, { method: "DELETE" });
}

/** Uploads one file with progress (fetch cannot report upload progress, XHR can). */
export function uploadFile(
  conversationId: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const query = new URLSearchParams({ name: file.name, type: file.type || "application/octet-stream" });
    const request = new XMLHttpRequest();
    request.open("POST", `/api/conversations/${conversationId}/files?${query.toString()}`);
    request.withCredentials = true;
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded / event.total);
      }
    };
    request.onload = () => {
      let data: unknown = null;
      try {
        data = JSON.parse(request.responseText);
      } catch {
        // Handled below.
      }
      if (request.status === 201 && data && typeof data === "object" && "attachment" in data) {
        resolve((data as { attachment: Attachment }).attachment);
        return;
      }
      const message =
        data && typeof data === "object" && "error" in data
          ? String((data as { error: { message?: string } }).error.message ?? "Upload failed.")
          : "Upload failed.";
      reject(new ApiError("bad_request", message, request.status));
    };
    request.onerror = () => reject(new ApiError("network", "The upload failed. Check your connection.", 0));
    request.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => request.abort());
    request.send(file);
  });
}

/** Replaces a changed message (edit, reaction, reply count) wherever it is cached. */
export function replaceMessage(queryClient: QueryClient, message: Message): void {
  if (queryClient.getQueryData(chatKeys.threadParent(message.conversationId, message.id))) {
    queryClient.setQueryData(chatKeys.threadParent(message.conversationId, message.id), message);
  }
  queryClient.setQueriesData<Timeline>({ queryKey: chatKeys.messages(message.conversationId) }, (data) => {
    if (!data) {
      return data;
    }
    let found = false;
    const pages = data.pages.map((page) => {
      const index = page.messages.findIndex((entry) => entry.id === message.id);
      if (index === -1) {
        return page;
      }
      found = true;
      const messages = [...page.messages];
      messages[index] = message;
      return { ...page, messages };
    });
    return found ? { ...data, pages } : data;
  });
}

/**
 * Appends a new message to the cached timelines it belongs to (the main timeline or its thread), but only
 * to those that already reach the present; a timeline opened around an older message is left alone.
 */
export function addCreatedMessage(queryClient: QueryClient, message: Message): void {
  const timeline = message.parentId ?? "main";
  const caches = queryClient.getQueriesData<Timeline>({ queryKey: chatKeys.messages(message.conversationId) });
  for (const [key, data] of caches) {
    if (!data || key[2] !== timeline) {
      continue;
    }
    if (data.pages.some((page) => page.messages.some((entry) => entry.id === message.id))) {
      continue;
    }
    const last = data.pages.at(-1);
    if (!last || last.hasMoreAfter) {
      continue;
    }
    const pages = [...data.pages.slice(0, -1), { ...last, messages: [...last.messages, message] }];
    queryClient.setQueryData<Timeline>(key, { ...data, pages });
  }
}
