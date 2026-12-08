import { ChannelName, type ChannelListing, type Contact } from "@lumio/shared";
import { Avatar, Button, cn, Dialog, Spinner, TextField, tileColorClass } from "@lumio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Hash, Lock } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { FormError } from "@/components/AuthLayout";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { chatKeys } from "./chat-api";

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void };

export const contactsKey = ["contacts"] as const;

export function useContacts(enabled = true) {
  return useQuery({
    queryKey: contactsKey,
    queryFn: async () => (await api<{ contacts: Contact[] }>("/contacts")).contacts,
    enabled,
  });
}

function errorText(error: unknown): string | null {
  if (!error) return null;
  return error instanceof ApiError ? error.message : "Something went wrong. Try again.";
}

/** Pick contacts with checkboxes (used for new channels and adding people). */
function ContactPicker({ selected, onToggle, exclude = [] }: { selected: Set<string>; onToggle: (id: string) => void; exclude?: string[] }) {
  const contacts = useContacts();
  const list = (contacts.data ?? []).filter((entry) => !exclude.includes(entry.id));
  if (contacts.isPending) {
    return <Spinner label="Loading contacts" />;
  }
  if (list.length === 0) {
    return <p className="text-13 text-muted">No contacts to pick yet. You can add people by email.</p>;
  }
  return (
    <ul className="flex max-h-52 flex-col overflow-y-auto rounded-control border border-line" aria-label="Contacts">
      {list.map((entry) => {
        const checked = selected.has(entry.id);
        return (
          <li key={entry.id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={checked}
              onClick={() => onToggle(entry.id)}
              className="flex min-h-11 w-full items-center gap-3 px-3 text-left text-14 hover:bg-raised"
            >
              <Avatar name={entry.name} size="sm" className={tileColorClass(entry.id)} />
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              <span className={cn("grid size-5 place-items-center rounded-[6px] border", checked ? "border-accent bg-accent text-on-accent" : "border-line")}>
                {checked ? <Check aria-hidden className="size-3.5" /> : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Start a DM with a contact, or with anyone by email address. */
export function NewMessageDialog({ open, onOpenChange }: DialogProps) {
  const navigate = useNavigate();
  const contacts = useContacts(open);
  const [email, setEmail] = useState("");
  const start = useMutation({
    mutationFn: (target: { userId: string } | { email: string }) => api<{ conversationId: string }>("/dms", { method: "POST", body: target }),
    onSuccess: ({ conversationId }) => {
      onOpenChange(false);
      setEmail("");
      void navigate({ to: "/chat/$conversationId", params: { conversationId } });
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New message" description="Message a contact, or anyone with a Lumio account.">
      {contacts.data && contacts.data.length > 0 ? (
        <ul className="flex max-h-60 flex-col overflow-y-auto" aria-label="Contacts">
          {contacts.data.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center gap-3 rounded-control px-2 text-left text-14 hover:bg-raised"
                onClick={() => start.mutate({ userId: entry.id })}
              >
                <Avatar name={entry.name} size="sm" className={tileColorClass(entry.id)} />
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                <span className="truncate text-12 text-muted">{entry.email}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (email.trim()) start.mutate({ email: email.trim() });
        }}
      >
        <TextField label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" />
        <FormError message={errorText(start.error)} />
        <Button type="submit" variant="accent" loading={start.isPending} disabled={!email.trim()}>
          Start conversation
        </Button>
      </form>
    </Dialog>
  );
}

export function NewChannelDialog({ open, onOpenChange }: DialogProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const privateId = useId();
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [nameError, setNameError] = useState<string | undefined>();
  const create = useMutation({
    mutationFn: (input: { name: string; topic: string; isPrivate: boolean; memberIds: string[] }) =>
      api<{ conversationId: string }>("/channels", { method: "POST", body: input }),
    onSuccess: ({ conversationId }) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      onOpenChange(false);
      setName("");
      setTopic("");
      setMembers(new Set());
      void navigate({ to: "/chat/$conversationId", params: { conversationId } });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = ChannelName.safeParse(name);
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]?.message);
      return;
    }
    setNameError(undefined);
    create.mutate({ name: parsed.data, topic, isPrivate, memberIds: [...members] });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="New channel" description="Channels are for a team or a topic.">
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} placeholder="launch-plan" error={nameError} autoComplete="off" />
        <TextField label="Topic (optional)" value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={250} />
        <label htmlFor={privateId} className="flex min-h-11 items-center gap-3 text-14">
          <input id={privateId} type="checkbox" checked={isPrivate} onChange={(event) => setPrivate(event.target.checked)} className="size-5 accent-[var(--accent)]" />
          <span>
            Private channel
            <span className="block text-12 text-muted">Only people who are added can find and read it.</span>
          </span>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-13 text-muted">Add people</span>
          <ContactPicker
            selected={members}
            onToggle={(id) =>
              setMembers((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
        </div>
        <FormError message={errorText(create.error)} />
        <Button type="submit" variant="accent" loading={create.isPending}>
          Create channel
        </Button>
      </form>
    </Dialog>
  );
}

export function BrowseChannelsDialog({ open, onOpenChange }: DialogProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const channels = useQuery({
    queryKey: ["channels"],
    queryFn: async () => (await api<{ channels: ChannelListing[] }>("/channels")).channels,
    enabled: open,
  });
  const join = useMutation({
    mutationFn: (id: string) => api(`/channels/${id}/join`, { method: "POST" }).then(() => id),
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversations });
      onOpenChange(false);
      void navigate({ to: "/chat/$conversationId", params: { conversationId: id } });
    },
    onError: (error) => toast(errorText(error) ?? "", "warning"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Browse channels" description="Public channels on this Lumio workspace.">
      {channels.isPending ? <Spinner label="Loading channels" /> : null}
      {channels.data?.length === 0 ? <p className="text-14 text-muted">No channels yet. Create the first one.</p> : null}
      <ul className="flex max-h-[50dvh] flex-col overflow-y-auto">
        {channels.data?.map((channel) => (
          <li key={channel.id} className="flex min-h-14 items-center gap-3 rounded-control px-2 hover:bg-raised">
            <Hash aria-hidden className="size-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-14 font-medium">{channel.name}</span>
              <span className="block truncate text-12 text-muted">
                {channel.memberCount} {channel.memberCount === 1 ? "member" : "members"}
                {channel.topic ? ` · ${channel.topic}` : ""}
              </span>
            </span>
            {channel.joined ? (
              <Button size="sm" variant="ghost" onClick={() => { onOpenChange(false); void navigate({ to: "/chat/$conversationId", params: { conversationId: channel.id } }); }}>
                Open
              </Button>
            ) : (
              <Button size="sm" loading={join.isPending && join.variables === channel.id} onClick={() => join.mutate(channel.id)} aria-label={`Join ${channel.name}`}>
                Join
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function AddPeopleDialog({ open, onOpenChange, conversationId, memberIds }: DialogProps & { conversationId: string; memberIds: string[] }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [email, setEmail] = useState("");
  const add = useMutation({
    mutationFn: () =>
      api<{ added: number }>(`/channels/${conversationId}/members`, {
        method: "POST",
        body: { userIds: [...selected], emails: email.trim() ? [email.trim()] : [] },
      }),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.detail(conversationId) });
      toast(added === 1 ? "Added 1 person" : `Added ${added} people`, "success");
      setSelected(new Set());
      setEmail("");
      onOpenChange(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add people" description="They can read the whole history.">
      <ContactPicker
        selected={selected}
        exclude={memberIds}
        onToggle={(id) =>
          setSelected((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
      />
      <TextField label="Or add by email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" />
      <FormError message={errorText(add.error)} />
      <Button variant="accent" loading={add.isPending} disabled={selected.size === 0 && !email.trim()} onClick={() => add.mutate()}>
        Add
      </Button>
    </Dialog>
  );
}

export function ChannelIcon({ isPrivate, className }: { isPrivate: boolean; className?: string }) {
  return isPrivate ? <Lock aria-label="Private" className={className} /> : <Hash aria-hidden className={className} />;
}
