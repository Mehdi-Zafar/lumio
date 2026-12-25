import { describePresence, type Presence, type UserStatusKind } from "@lumio/shared";
import { Avatar, Button, cn, Dialog, TextField, tileColorClass } from "@lumio/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { presenceTone } from "./PresenceDot";
import { usePresenceStore } from "./presence-store";
import { signOut } from "@/lib/sign-out";

const statuses: Array<{ value: UserStatusKind; label: string; hint: string }> = [
  { value: "auto", label: "Automatic", hint: "Online or away, depending on activity" },
  { value: "busy", label: "Busy", hint: "Calls ring without sound" },
  { value: "dnd", label: "Do not disturb", hint: "No calls or notifications" },
];

const itemClass =
  "flex min-h-11 cursor-default select-none items-center gap-3 rounded-[10px] px-3 text-14 outline-none data-[highlighted]:bg-raised";

/** Your avatar with a presence dot; opens status, custom status text, theme and sign out. */
export function StatusMenu({ userId, name }: { userId: string; name: string }) {
  const navigate = useNavigate();
  const mine = useQuery({
    queryKey: ["me", "status"],
    queryFn: async () => {
      const { presence } = await api<{ presence: Presence }>("/me/status");
      usePresenceStore.getState().set([presence]);
      return presence;
    },
  });
  const presence = usePresenceStore((state) => state.byUser[userId]) ?? mine.data;
  const [textOpen, setTextOpen] = useState(false);
  const [text, setText] = useState("");

  const save = useMutation({
    mutationFn: (input: { status: UserStatusKind; text: string | null }) => api<{ presence: Presence }>("/me/status", { method: "PUT", body: input }),
    onSuccess: ({ presence: next }) => usePresenceStore.getState().set([next]),
    onError: (error) => toast(error instanceof ApiError ? error.message : "Your status was not saved.", "warning"),
  });

  const status = presence?.status ?? "auto";
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="relative grid size-11 place-items-center rounded-full hover:bg-raised"
          >
            <span className="sr-only">Your status: {describePresence(presence)}</span>
            <span aria-hidden>
              <Avatar name={name} size="sm" className={tileColorClass(userId)} />
            </span>
            <span className={cn("absolute bottom-1.5 right-1.5 size-3 rounded-full ring-2 ring-surface", presenceTone(presence))} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={6} className="lumio-fade z-50 w-72 rounded-card border border-line bg-surface p-1.5 text-text shadow-float">
            <div className="px-3 py-2">
              <p className="truncate text-14 font-semibold">{name}</p>
              <p className="truncate text-12 text-muted">
                {describePresence(presence)}
                {presence?.statusText ? ` · ${presence.statusText}` : ""}
              </p>
            </div>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.RadioGroup
              value={status}
              onValueChange={(value) => save.mutate({ status: value as UserStatusKind, text: presence?.statusText ?? null })}
            >
              {statuses.map((option) => (
                <DropdownMenu.RadioItem key={option.value} value={option.value} className={itemClass}>
                  <span className="grid size-4 place-items-center">
                    <DropdownMenu.ItemIndicator>
                      <Check aria-hidden className="size-4" />
                    </DropdownMenu.ItemIndicator>
                  </span>
                  <span>
                    {option.label}
                    <span className="block text-12 text-muted">{option.hint}</span>
                  </span>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Item
              className={itemClass}
              onSelect={() => {
                setText(presence?.statusText ?? "");
                setTextOpen(true);
              }}
            >
              {presence?.statusText ? "Change status message" : "Set a status message"}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <div className="px-2 py-1.5">
              <ThemeSwitcher className="w-full justify-between" />
            </div>
            <DropdownMenu.Item
              className={itemClass}
              onSelect={() => void signOut().then(() => navigate({ to: "/" }).then(() => window.location.reload()))}
            >
              Sign out
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Dialog open={textOpen} onOpenChange={setTextOpen} title="Status message" description="Shown next to your name to your contacts.">
        <TextField label="Message" value={text} maxLength={80} onChange={(event) => setText(event.target.value)} placeholder="Heads down until 3pm" />
        <div className="flex justify-end gap-2">
          {presence?.statusText ? (
            <Button variant="ghost" onClick={() => { save.mutate({ status, text: null }); setTextOpen(false); }}>
              Clear
            </Button>
          ) : null}
          <Button variant="accent" onClick={() => { save.mutate({ status, text: text.trim() || null }); setTextOpen(false); }}>
            Save
          </Button>
        </div>
      </Dialog>
    </>
  );
}
