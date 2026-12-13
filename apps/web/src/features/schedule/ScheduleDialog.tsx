import { MeetingSchedule, Passcode, type Recurrence, type ScheduledMeeting } from "@lumio/shared";
import { Button, Dialog, SelectField, TextField } from "@lumio/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { FormError } from "@/components/AuthLayout";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

const repeats: Array<{ value: Recurrence; label: string }> = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Every weekday" },
  { value: "weekly", label: "Every week" },
  { value: "biweekly", label: "Every 2 weeks" },
  { value: "monthly", label: "Every month" },
];

const durations = [15, 30, 45, 60, 90, 120, 180, 240];

const pad = (value: number) => String(value).padStart(2, "0");
const dateValue = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const timeValue = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

/** The next full hour: a sensible default that is never in the past. */
function nextHour(): Date {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return date;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set to reschedule an existing meeting. */
  meeting?: ScheduledMeeting | undefined;
};

/** Schedules a meeting, or changes one. Times are entered in the browser's own time zone. */
export function ScheduleDialog({ open, onOpenChange, meeting }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={meeting ? "Change meeting" : "Schedule a meeting"}
      description={`Times are in ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}
    >
      {open ? <ScheduleForm meeting={meeting} onDone={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function ScheduleForm({ meeting, onDone }: { meeting: ScheduledMeeting | undefined; onDone: () => void }) {
  const queryClient = useQueryClient();
  const initial = meeting ? new Date(meeting.schedule.startsAt) : nextHour();
  const [title, setTitle] = useState(meeting?.title ?? "");
  const [date, setDate] = useState(dateValue(initial));
  const [time, setTime] = useState(timeValue(initial));
  const [duration, setDuration] = useState(meeting?.schedule.durationMinutes ?? 30);
  const [recurrence, setRecurrence] = useState<Recurrence>(meeting?.schedule.recurrence ?? "none");
  const [waitingRoom, setWaitingRoom] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: object) =>
      meeting
        ? api(`/meetings/${meeting.code}/schedule`, { method: "PATCH", body })
        : api("/meetings", { method: "POST", body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me", "upcoming"] });
      toast(meeting ? "Meeting updated" : "Meeting scheduled", "success");
      onDone();
    },
    onError: (error) => setProblem(error instanceof ApiError ? error.message : "Could not save the meeting."),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const start = new Date(`${date}T${time}`);
    const schedule = MeetingSchedule.safeParse({
      startsAt: Number.isNaN(start.getTime()) ? "" : start.toISOString(),
      durationMinutes: duration,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      recurrence,
    });
    if (!schedule.success) {
      setProblem(schedule.error.issues[0]?.message ?? "Check the date and time.");
      return;
    }
    const secret = passcode ? Passcode.safeParse(passcode) : null;
    if (secret && !secret.success) {
      setProblem(secret.error.issues[0]?.message ?? "Check the passcode.");
      return;
    }
    setProblem(null);
    save.mutate({
      ...(title.trim() ? { title: title.trim() } : {}),
      schedule: schedule.data,
      ...(meeting ? {} : { waitingRoom, ...(secret ? { passcode: secret.data } : {}) }),
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <TextField label="Title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="Product sync" />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
        <TextField label="Start time" type="time" value={time} onChange={(event) => setTime(event.target.value)} required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Length"
          value={String(duration)}
          onChange={(event) => setDuration(Number(event.target.value))}
          options={[...new Set([...durations, duration])]
            .sort((a, b) => a - b)
            .map((minutes) => ({ value: String(minutes), label: `${minutes} minutes` }))}
        />
        <SelectField
          label="Repeats"
          value={recurrence}
          onChange={(event) => setRecurrence(event.target.value as Recurrence)}
          options={repeats}
        />
      </div>
      {meeting ? null : (
        <>
          <label className="flex min-h-11 items-center gap-3 text-14">
            <input type="checkbox" checked={waitingRoom} onChange={(event) => setWaitingRoom(event.target.checked)} className="size-5 accent-accent" />
            Waiting room: people wait until you let them in
          </label>
          <TextField
            label="Passcode (optional)"
            value={passcode}
            onChange={(event) => setPasscode(event.target.value)}
            autoComplete="off"
            maxLength={32}
          />
        </>
      )}
      <FormError message={problem} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="accent" loading={save.isPending}>
          {meeting ? "Save changes" : "Schedule"}
        </Button>
      </div>
    </form>
  );
}
