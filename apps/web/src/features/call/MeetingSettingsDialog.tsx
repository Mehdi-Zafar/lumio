import { Passcode, type MeetingSummary, type PublicMeetingSettings, type UpdateMeetingSettingsInput } from "@lumio/shared";
import { Button, Dialog, DialogClose, SelectField, Spinner, TextField } from "@lumio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCallInfo } from "./call-context";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/** Host-only meeting security and permissions. Every change is enforced by the server, not just the UI. */
export function MeetingSettingsDialog({ open, onOpenChange }: Props) {
  const { code } = useCallInfo();
  const summary = useQuery({
    queryKey: ["meeting", code],
    queryFn: () => api<MeetingSummary>(`/meetings/${code}`),
    enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Meeting settings" description="Changes apply to everyone right away.">
      {summary.data ? <SettingsForm settings={summary.data.settings} /> : <Spinner label="Loading settings" />}
      <DialogClose asChild>
        <Button variant="accent" className="self-end">
          Done
        </Button>
      </DialogClose>
    </Dialog>
  );
}

function SettingsForm({ settings }: { settings: PublicMeetingSettings }) {
  const { code } = useCallInfo();
  const queryClient = useQueryClient();
  const [passcode, setPasscode] = useState("");
  const [passcodeError, setPasscodeError] = useState<string | undefined>();

  const update = useMutation({
    mutationFn: (input: UpdateMeetingSettingsInput) =>
      api<{ settings: PublicMeetingSettings }>(`/meetings/${code}/settings`, { method: "PATCH", body: input }),
    onSuccess: ({ settings: next }) => {
      queryClient.setQueryData<MeetingSummary>(["meeting", code], (old) => (old ? { ...old, settings: next } : old));
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : "Could not save the setting.", "warning"),
  });

  function savePasscode(event: FormEvent) {
    event.preventDefault();
    const parsed = Passcode.safeParse(passcode);
    if (!parsed.success) {
      setPasscodeError(parsed.error.issues[0]?.message);
      return;
    }
    setPasscodeError(undefined);
    update.mutate({ passcode: parsed.data }, { onSuccess: () => { setPasscode(""); toast("Passcode set", "success"); } });
  }

  return (
    <div className="flex flex-col gap-4">
      <Toggle
        label="Waiting room"
        hint="People wait until a host lets them in."
        checked={settings.waitingRoom}
        onChange={(waitingRoom) => update.mutate({ waitingRoom })}
      />
      <Toggle
        label="Lock meeting"
        hint="No one new can join, even with the link."
        checked={settings.locked}
        onChange={(locked) => update.mutate({ locked })}
      />
      <Toggle
        label="Let participants unmute"
        hint="When off, people stay muted until a host lets them speak."
        checked={settings.allowUnmute}
        onChange={(allowUnmute) => update.mutate({ allowUnmute })}
      />
      <Toggle
        label="Let participants chat"
        hint="When off, only hosts and co-hosts can post in the meeting chat."
        checked={settings.allowChat}
        onChange={(allowChat) => update.mutate({ allowChat })}
      />
      <SelectField
        label="Who can share their screen"
        value={settings.screenShare}
        onChange={(event) => update.mutate({ screenShare: event.target.value as "everyone" | "hosts" })}
        options={[
          { value: "everyone", label: "Everyone" },
          { value: "hosts", label: "Hosts and co-hosts only" },
        ]}
      />
      <form onSubmit={savePasscode} className="flex flex-col gap-2" noValidate>
        <TextField
          label={settings.hasPasscode ? "Change passcode" : "Passcode"}
          hint={settings.hasPasscode ? "A passcode is set. People joining must enter it." : "Optional. Guests and new joiners must enter it."}
          value={passcode}
          onChange={(event) => setPasscode(event.target.value)}
          error={passcodeError}
          autoComplete="off"
          maxLength={32}
        />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={passcode.length === 0}>
            Save passcode
          </Button>
          {settings.hasPasscode ? (
            <Button size="sm" variant="ghost" onClick={() => update.mutate({ passcode: null })}>
              Remove passcode
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: ReactNode; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-14 font-medium">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-12 text-muted">
          {hint}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        onClick={() => onChange(!checked)}
        className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full border border-line bg-raised transition-colors transition-lumio aria-checked:border-accent aria-checked:bg-accent"
      >
        <span
          aria-hidden
          className="absolute left-0.5 top-0.5 size-5 rounded-full bg-text transition-transform transition-lumio [[aria-checked=true]>&]:translate-x-5 [[aria-checked=true]>&]:bg-on-accent"
        />
      </button>
    </div>
  );
}
