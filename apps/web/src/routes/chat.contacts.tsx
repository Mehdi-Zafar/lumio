import { AddContactInput, describePresence, type Contact } from "@lumio/shared";
import { Avatar, Button, Spinner, TextField, tileColorClass } from "@lumio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, MessageSquare, Phone, UserMinus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { FormError } from "@/components/AuthLayout";
import { contactsKey, useContacts } from "@/features/chat/dialogs";
import { PresenceDot } from "@/features/presence/PresenceDot";
import { usePresence, usePresenceStore } from "@/features/presence/presence-store";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

export const Route = createFileRoute("/chat/contacts")({
  component: ContactsPage,
});

function ContactsPage() {
  const contacts = useContacts();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();

  const add = useMutation({
    mutationFn: (value: string) => api("/contacts", { method: "POST", body: { email: value } }),
    onSuccess: async () => {
      setEmail("");
      await queryClient.invalidateQueries({ queryKey: contactsKey });
      toast("Contact added", "success");
    },
  });

  const list = contacts.data ?? [];
  // Seed the presence store from the list so dots show before live updates arrive.
  useEffect(() => {
    if (contacts.data) {
      usePresenceStore.getState().set(contacts.data.map((entry) => entry.presence));
    }
  }, [contacts.data]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = AddContactInput.safeParse({ email });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message);
      return;
    }
    setFieldError(undefined);
    add.mutate(parsed.data.email);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-16 items-center gap-3 border-b border-line px-4">
        <Link to="/chat" aria-label="Back to conversations" className="grid size-11 place-items-center rounded-control text-muted hover:bg-raised md:hidden">
          <ArrowLeft aria-hidden className="size-5" />
        </Link>
        <h1 className="font-display text-18 font-semibold">Contacts</h1>
      </header>
      <div className="mx-auto flex w-full max-w-2xl min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        <form onSubmit={submit} noValidate className="flex flex-col gap-3 rounded-card border border-line p-4 sm:flex-row sm:items-end">
          <div className="flex-1">
            <TextField label="Add a contact by email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} error={fieldError} placeholder="name@example.com" />
          </div>
          <Button type="submit" variant="accent" loading={add.isPending}>
            Add contact
          </Button>
        </form>
        <FormError message={add.error ? (add.error instanceof ApiError ? add.error.message : "Could not add that contact.") : null} />
        {contacts.isPending ? <Spinner label="Loading contacts" /> : null}
        {contacts.data?.length === 0 ? <p className="text-center text-14 text-muted">No contacts yet. Add people by the email they use for Lumio.</p> : null}
        <ul className="flex flex-col gap-1" aria-label="Your contacts">
          {list.map((entry) => (
            <ContactRow key={entry.id} contact={entry} />
          ))}
        </ul>
      </div>
    </div>
  );
}

function ContactRow({ contact }: { contact: Contact }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const presence = usePresence(contact.id) ?? contact.presence;
  const open = useMutation({
    mutationFn: () => api<{ conversationId: string }>("/dms", { method: "POST", body: { userId: contact.id } }),
  });
  async function message(call: boolean) {
    try {
      const { conversationId } = await open.mutateAsync();
      if (call) {
        const started = await api<{ call: { id: string; meetingCode: string }; joinExisting: boolean }>("/calls", { method: "POST", body: { conversationId } });
        void navigate({
          to: "/m/$code",
          params: { code: started.call.meetingCode },
          search: started.joinExisting ? { autojoin: true } : { autojoin: true, call: started.call.id },
        });
        return;
      }
      void navigate({ to: "/chat/$conversationId", params: { conversationId } });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "That did not work.", "warning");
    }
  }
  return (
    <li data-testid="contact" className="flex min-h-16 items-center gap-3 rounded-card px-3 hover:bg-raised">
      <span className="relative">
        <Avatar name={contact.name} className={tileColorClass(contact.id)} />
        <PresenceDot userId={contact.id} className="absolute -bottom-0.5 -right-0.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-14 font-semibold">{contact.name}</span>
        <span className="block truncate text-12 text-muted">
          {describePresence(presence)}
          {presence.statusText ? ` · ${presence.statusText}` : ""}
        </span>
      </span>
      <Button size="sm" variant="ghost" aria-label={`Message ${contact.name}`} icon={<MessageSquare aria-hidden className="size-4" />} onClick={() => void message(false)} />
      <Button size="sm" variant="ghost" aria-label={`Call ${contact.name}`} icon={<Phone aria-hidden className="size-4" />} onClick={() => void message(true)} />
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Remove ${contact.name}`}
        icon={<UserMinus aria-hidden className="size-4" />}
        onClick={() => void api(`/contacts/${contact.id}`, { method: "DELETE" }).then(() => queryClient.invalidateQueries({ queryKey: contactsKey }))}
      />
    </li>
  );
}
