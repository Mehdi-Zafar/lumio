import { spreadEvenly, type Breakouts } from "@lumio/shared";
import { Button, Dialog, SelectField } from "@lumio/ui";
import { useState } from "react";
import { useCallInfo } from "@/features/call/call-context";
import { roleOf, useRoomParticipants } from "@/features/call/use-participant-state";
import { useRoomState } from "@/features/recording/room-state";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useSideRooms } from "./use-side-room";

type Person = { identity: string; name: string; isHost: boolean };

/** Where the host sets up, watches and closes breakout rooms. */
export function BreakoutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { breakouts } = useRoomState();
  const people: Person[] = useRoomParticipants().map((participant) => ({
    identity: participant.identity,
    name: (participant.name || participant.identity) + (participant.isLocal ? " (You)" : ""),
    isHost: roleOf(participant) === "host" || roleOf(participant) === "cohost",
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Breakout rooms"
      description="Smaller rooms inside this meeting. They are not recorded or transcribed."
    >
      {breakouts ? <Running breakouts={breakouts} people={people} onClose={() => onOpenChange(false)} /> : <Setup people={people} />}
    </Dialog>
  );
}

async function request(code: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<boolean> {
  try {
    await api(`/meetings/${code}/breakouts`, { method, ...(body === undefined ? {} : { body }) });
    return true;
  } catch (error) {
    toast(error instanceof ApiError ? error.message : "That did not work. Try again.", "warning");
    return false;
  }
}

function Setup({ people }: { people: Person[] }) {
  const { code } = useCallInfo();
  const [count, setCount] = useState(2);
  /** Choices the host made; everyone else is spread evenly. -1 keeps someone in the main room. */
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const spread = spreadEvenly(people.filter((person) => !person.isHost).map((person) => person.identity), count);
  const roomFor = (identity: string) => {
    const pick = chosen[identity] ?? spread[identity] ?? -1;
    return pick < count ? pick : -1;
  };
  const names = Array.from({ length: count }, (_, index) => `Room ${index + 1}`);
  const options = [{ value: "-1", label: "Main room" }, ...names.map((name, index) => ({ value: String(index), label: name }))];

  async function start() {
    setBusy(true);
    const assignments: Record<string, number> = {};
    for (const person of people) {
      const room = roomFor(person.identity);
      if (room >= 0) {
        assignments[person.identity] = room;
      }
    }
    await request(code, "POST", { names, assignments });
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <SelectField
        label="Number of rooms"
        value={String(count)}
        onChange={(event) => setCount(Number(event.target.value))}
        options={[1, 2, 3, 4, 5, 6, 8, 10].map((value) => ({ value: String(value), label: String(value) }))}
      />
      <ul aria-label="Who goes where" className="flex max-h-[40dvh] flex-col gap-2 overflow-y-auto">
        {people.map((person) => (
          <li key={person.identity}>
            <SelectField
              label={person.name}
              value={String(roomFor(person.identity))}
              onChange={(event) => setChosen({ ...chosen, [person.identity]: Number(event.target.value) })}
              options={options}
            />
          </li>
        ))}
      </ul>
      <Button variant="accent" loading={busy} onClick={() => void start()}>
        Open rooms
      </Button>
    </div>
  );
}

function Running({ breakouts, people, onClose }: { breakouts: Breakouts; people: Person[]; onClose: () => void }) {
  const { code } = useCallInfo();
  const side = useSideRooms();
  const [busy, setBusy] = useState(false);
  const options = [{ value: "", label: "Main room" }, ...breakouts.rooms.map((room) => ({ value: room.id, label: room.name }))];

  async function closeAll() {
    setBusy(true);
    if (await request(code, "DELETE")) {
      onClose();
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Open rooms" className="flex flex-col gap-2">
        {breakouts.rooms.map((room) => {
          const members = people.filter((person) => breakouts.assignments[person.identity] === room.id);
          const here = side.active?.ref.kind === "breakout" && side.active.ref.id === room.id;
          return (
            <li key={room.id} className="flex items-center gap-3 rounded-card border border-line p-3">
              <span className="min-w-0 flex-1">
                <span className="block text-14 font-semibold">{room.name}</span>
                <span className="block text-13 text-muted">{members.map((person) => person.name).join(", ") || "Nobody yet"}</span>
              </span>
              <Button
                size="sm"
                aria-label={`Join ${room.name}`}
                disabled={here || side.busy}
                onClick={() => {
                  onClose();
                  void side.join({ kind: "breakout", id: room.id });
                }}
              >
                {here ? "You are here" : "Join"}
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="flex max-h-[30dvh] flex-col gap-2 overflow-y-auto">
        {people.map((person) => (
          <SelectField
            key={person.identity}
            label={`Move ${person.name}`}
            value={breakouts.assignments[person.identity] ?? ""}
            onChange={(event) => void request(code, "PATCH", { userId: person.identity, roomId: event.target.value || null })}
            options={options}
          />
        ))}
      </div>
      <Button variant="danger" loading={busy} onClick={() => void closeAll()}>
        Close all rooms
      </Button>
    </div>
  );
}
