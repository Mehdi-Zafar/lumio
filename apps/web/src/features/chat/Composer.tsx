import { FILE_MAX_BYTES, MAX_ATTACHMENTS, MESSAGE_MAX_LENGTH, topics, type Attachment, type ConversationMember } from "@lumio/shared";
import { Avatar, Button, cn, Spinner, tileColorClass } from "@lumio/ui";
import { Lock, Paperclip, SendHorizontal, X } from "lucide-react";
import { useId, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ApiError } from "@/lib/api";
import { realtime } from "@/lib/realtime";
import { toast } from "@/lib/toast";
import { uploadFile } from "./chat-api";
import { formatSize } from "./MessageItem";
import { encodeMentions } from "./plain-text";
import { useSendMessage } from "./use-timeline";

type Upload = { key: string; file: File; progress: number; attachment: Attachment | null; error: string | null; abort: AbortController };

type Props = {
  conversationId: string;
  parentId: string | null;
  placeholder: string;
  me: string | null;
  members: readonly ConversationMember[];
  canPost: boolean;
  blockedReason: string | null;
  autoFocus?: boolean;
};

const MENTION_QUERY = /(?:^|\s)@([\p{L}\p{N}._-]{0,30})$/u;

/**
 * Message box: Enter sends, Shift+Enter adds a line, "@" picks someone to mention, files can be attached,
 * dropped or pasted. Typing is announced to others (throttled).
 */
export function Composer({ conversationId, parentId, placeholder, me, members, canPost, blockedReason, autoFocus }: Props) {
  const { send } = useSendMessage(conversationId);
  const [text, setText] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [mention, setMention] = useState<{ query: string; start: number; index: number } | null>(null);
  const picked = useRef(new Map<string, string>());
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyped = useRef(0);
  const listId = useId();

  const candidates = mention
    ? members
        .filter((member) => member.id !== me && member.name.toLowerCase().split(/\s+/).some((word) => word.startsWith(mention.query.toLowerCase())))
        .slice(0, 6)
    : [];

  if (!canPost) {
    return (
      <p role="status" className="mx-3 mb-3 flex min-h-11 items-center gap-2 rounded-control border border-line bg-raised px-4 text-13 text-muted">
        <Lock aria-hidden className="size-4 shrink-0" />
        {blockedReason ?? "You cannot post here."}
      </p>
    );
  }

  function announceTyping() {
    const now = Date.now();
    if (now - lastTyped.current > 2500) {
      lastTyped.current = now;
      realtime.typing(topics.conversation(conversationId));
    }
  }

  function onChange(value: string, caret: number) {
    setText(value);
    if (value.trim()) {
      announceTyping();
    }
    const match = MENTION_QUERY.exec(value.slice(0, caret));
    setMention(match ? { query: match[1] ?? "", start: caret - (match[1]?.length ?? 0) - 1, index: 0 } : null);
  }

  function pick(member: ConversationMember) {
    if (!mention) {
      return;
    }
    const caret = input.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${member.name} ${text.slice(caret)}`;
    picked.current.set(member.name, member.id);
    // The caret moves before this handler returns. Moved any later, it jumps back over what has been typed since.
    flushSync(() => {
      setText(next);
      setMention(null);
    });
    const position = mention.start + member.name.length + 2;
    input.current?.focus();
    input.current?.setSelectionRange(position, position);
  }

  function addFiles(files: File[]) {
    const room = MAX_ATTACHMENTS - uploads.length;
    if (files.length > room) {
      toast(`You can attach up to ${MAX_ATTACHMENTS} files to one message.`, "warning");
    }
    for (const file of files.slice(0, Math.max(0, room))) {
      if (file.size > FILE_MAX_BYTES) {
        toast(`${file.name} is larger than 25 MB.`, "warning");
        continue;
      }
      const key = crypto.randomUUID();
      const abort = new AbortController();
      setUploads((current) => [...current, { key, file, progress: 0, attachment: null, error: null, abort }]);
      const update = (patch: Partial<Upload>) =>
        setUploads((current) => current.map((entry) => (entry.key === key ? { ...entry, ...patch } : entry)));
      uploadFile(conversationId, file, (progress) => update({ progress }), abort.signal)
        .then((attachment) => update({ attachment, progress: 1 }))
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") {
            return;
          }
          update({ error: error instanceof ApiError ? error.message : "Upload failed." });
        });
    }
  }

  const uploading = uploads.some((entry) => !entry.attachment && !entry.error);
  const ready = uploads.flatMap((entry) => (entry.attachment ? [entry.attachment] : []));
  const canSend = !uploading && (text.trim().length > 0 || ready.length > 0) && text.length <= MESSAGE_MAX_LENGTH;

  function submit() {
    if (!canSend) {
      return;
    }
    const body = encodeMentions(text.trim(), picked.current);
    const mentions = [...picked.current].filter(([name]) => text.includes(`@${name}`)).map(([name, id]) => ({ id, name }));
    send({ body, parentId, attachments: ready, mentions });
    setText("");
    setUploads([]);
    picked.current = new Map();
    setMention(null);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (mention && candidates.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setMention({ ...mention, index: (mention.index + step + candidates.length) % candidates.length });
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        const chosen = candidates[mention.index];
        if (chosen) {
          pick(chosen);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...event.clipboardData.files];
    if (files.length > 0) {
      event.preventDefault();
      addFiles(files);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    if (event.dataTransfer.files.length > 0) {
      event.preventDefault();
      addFiles([...event.dataTransfer.files]);
    }
  }

  const activeId = mention && candidates[mention.index] ? `${listId}-${candidates[mention.index]?.id}` : undefined;

  return (
    <div className="relative px-3 pb-3" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
      {mention && candidates.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="People to mention"
          className="lumio-fade absolute inset-x-3 bottom-full z-20 mb-2 rounded-card border border-line bg-surface p-1.5 shadow-float"
        >
          {candidates.map((member, index) => (
            <li
              key={member.id}
              id={`${listId}-${member.id}`}
              role="option"
              aria-selected={index === mention.index}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] px-3 text-14",
                index === mention.index && "bg-raised",
              )}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(member);
              }}
            >
              <Avatar name={member.name} size="sm" className={tileColorClass(member.id)} />
              {member.name}
              {member.isGuest ? <span className="text-12 text-muted">Guest</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-2 rounded-card border border-line bg-raised p-2 focus-within:border-accent">
        {uploads.length > 0 ? (
          <ul aria-label="Attachments" className="flex flex-wrap gap-2">
            {uploads.map((entry) => (
              <li
                key={entry.key}
                className={cn("flex min-h-10 max-w-60 items-center gap-2 rounded-control border bg-surface px-2.5 text-13", entry.error ? "border-danger" : "border-line")}
              >
                {!entry.attachment && !entry.error ? <Spinner className="size-3.5 text-muted" /> : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{entry.file.name}</span>
                  <span className={cn("block text-12", entry.error ? "text-danger" : "text-muted")}>
                    {entry.error ?? (entry.attachment ? formatSize(entry.file.size) : `Uploading ${Math.round(entry.progress * 100)}%`)}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${entry.file.name}`}
                  className="grid size-7 place-items-center rounded-[8px] text-muted hover:bg-raised"
                  onClick={() => {
                    entry.abort.abort();
                    setUploads((current) => current.filter((item) => item.key !== entry.key));
                  }}
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-end gap-1.5">
          <button
            type="button"
            aria-label="Attach files"
            className="grid size-10 shrink-0 place-items-center rounded-control text-muted hover:bg-surface hover:text-text"
            onClick={() => fileInput.current?.click()}
          >
            <Paperclip aria-hidden className="size-5" />
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            data-testid="file-input"
            onChange={(event) => {
              addFiles([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
          <textarea
            ref={input}
            aria-label={placeholder}
            placeholder={placeholder}
            autoFocus={autoFocus}
            value={text}
            rows={Math.min(8, Math.max(1, text.split("\n").length))}
            maxLength={MESSAGE_MAX_LENGTH + 100}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={Boolean(mention && candidates.length > 0)}
            aria-controls={listId}
            aria-activedescendant={activeId}
            onChange={(event) => onChange(event.target.value, event.target.selectionStart)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={() => setMention(null)}
            className="min-h-10 flex-1 resize-none bg-transparent px-1 py-2 text-14 text-text placeholder:text-muted focus-visible:outline-none"
          />
          <Button
            variant="accent"
            aria-label="Send message"
            disabled={!canSend}
            icon={<SendHorizontal aria-hidden className="size-5" />}
            className="size-10 shrink-0 px-0"
            onClick={submit}
          />
        </div>
      </div>
      {text.length > MESSAGE_MAX_LENGTH ? (
        <p role="alert" className="mt-1 text-12 text-danger">
          That message is {text.length - MESSAGE_MAX_LENGTH} characters too long.
        </p>
      ) : null}
    </div>
  );
}
