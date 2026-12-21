import { ChannelName, type ConversationDetail, type UpdateChannelInput } from "@lumio/shared";
import { Avatar, Button, Dialog, TextField, tileColorClass } from "@lumio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { FormError } from "@/components/AuthLayout";
import { chatKeys } from "@/features/chat/chat-api";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; detail: ConversationDetail; me: string };

/** Rename, describe, archive and prune a channel. Offered only to the person who runs it. */
export function ChannelSettingsDialog({ open, onOpenChange, detail, me }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Channel settings">
      {open ? <Settings detail={detail} me={me} onDone={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function useChannelChange(conversationId: string) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: chatKeys.detail(conversationId) });
    void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
  };
  return useMutation({
    mutationFn: (change: { update: UpdateChannelInput } | { remove: string }) =>
      "update" in change
        ? api(`/channels/${conversationId}`, { method: "PATCH", body: change.update })
        : api(`/channels/${conversationId}/members/${encodeURIComponent(change.remove)}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
}

function Settings({ detail, me, onDone }: { detail: ConversationDetail; me: string; onDone: () => void }) {
  const { conversation, members } = detail;
  const change = useChannelChange(conversation.id);
  const [name, setName] = useState(conversation.title);
  const [topic, setTopic] = useState(conversation.topic ?? "");
  const [nameError, setNameError] = useState<string | undefined>();

  function save(event: FormEvent) {
    event.preventDefault();
    const parsed = ChannelName.safeParse(name);
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]?.message);
      return;
    }
    setNameError(undefined);
    change.mutate({ update: { name: parsed.data, topic } }, { onSuccess: onDone });
  }

  function setArchived(archived: boolean) {
    change.mutate(
      { update: { archived } },
      {
        onSuccess: () => {
          toast(archived ? "Channel archived. Its messages stay readable." : "Channel restored.", "info");
          onDone();
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <FormError message={change.error ? (change.error instanceof ApiError ? change.error.message : "That did not work. Try again.") : null} />
      <form onSubmit={save} className="flex flex-col gap-3" noValidate>
        <TextField label="Channel name" value={name} onChange={(event) => setName(event.target.value)} error={nameError} maxLength={40} />
        <TextField label="Topic" value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={250} />
        <Button type="submit" variant="accent" className="self-end" loading={change.isPending}>
          Save
        </Button>
      </form>

      <section aria-labelledby="channel-members" className="flex flex-col gap-1">
        <h3 id="channel-members" className="text-12 font-semibold uppercase tracking-wide text-muted">
          Members ({members.length})
        </h3>
        <ul className="flex max-h-52 flex-col overflow-y-auto">
          {members.map((member) => (
            <li key={member.id} className="flex min-h-11 items-center gap-3">
              <Avatar name={member.name} size="sm" className={tileColorClass(member.id)} />
              <span className="min-w-0 flex-1 truncate text-14">
                {member.name}
                {member.id === me ? <span className="text-muted"> (You)</span> : null}
              </span>
              {member.id === me ? null : (
                <Button size="sm" variant="ghost" aria-label={`Remove ${member.name}`} disabled={change.isPending} onClick={() => change.mutate({ remove: member.id })}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-13 text-muted">
          {conversation.archived ? "Archived: nobody can post here." : "Archiving keeps the history and stops new messages."}
        </p>
        <Button size="sm" variant={conversation.archived ? "outline" : "danger"} disabled={change.isPending} onClick={() => setArchived(!conversation.archived)}>
          {conversation.archived ? "Restore" : "Archive"}
        </Button>
      </div>
    </div>
  );
}
