import { useLocalParticipant, useParticipantInfo, useTrackMutedIndicator } from "@livekit/components-react";
import { isHostRole, parseParticipantMetadata, type HostAction, type ParticipantRole, type WaitingParticipant } from "@lumio/shared";
import { Avatar, Button, Chip, cn } from "@lumio/ui";
import { Track, type Participant } from "livekit-client";
import { Hand, Headphones, MicOff, MoreVertical } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { useRoomState } from "@/features/recording/room-state";
import { useSideRooms } from "@/features/side-rooms/use-side-room";
import { TalkTimeCard } from "@/features/talk-time/TalkTimeCard";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCallInfo } from "./call-context";
import { decideLobby, useRemoveFromLobbyCache } from "./use-lobby";
import { canSpeakOf, roleOf, useHandQueue, useRole, useRoomParticipants } from "./use-participant-state";

const roleLabel: Record<ParticipantRole, string | null> = {
  host: "Host",
  cohost: "Co-host",
  participant: null,
  guest: "Guest",
};

const rank: Record<ParticipantRole, number> = { host: 0, cohost: 1, participant: 2, guest: 3 };

/** People tab of the side panel: waiting room, raised hands and everyone in the call. */
export function PeoplePanel({ waiting }: { waiting: WaitingParticipant[] }) {
  const participants = useRoomParticipants();
  const { localParticipant } = useLocalParticipant();
  const myRole = useRole(localParticipant);
  const host = isHostRole(myRole);
  const hands = useHandQueue();

  const sorted = [...participants].sort((a, b) => {
    if (a.isLocal !== b.isLocal) {
      return a.isLocal ? -1 : 1;
    }
    const byRole = rank[roleOf(a)] - rank[roleOf(b)];
    return byRole !== 0 ? byRole : (a.name || a.identity).localeCompare(b.name || b.identity);
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3">
        {host && waiting.length > 0 ? <WaitingSection waiting={waiting} /> : null}
        {hands.entries.length > 0 ? (
          <section aria-labelledby="hands-heading" className="flex flex-col gap-1">
            <h3 id="hands-heading" className="px-2 text-12 font-semibold uppercase tracking-wide text-muted">
              Raised hands
            </h3>
            <ol className="flex flex-col">
              {hands.entries.map((entry, index) => (
                <li key={entry.identity} className="flex min-h-11 items-center gap-3 rounded-control px-2">
                  <span className="grid size-6 place-items-center rounded-full bg-accent text-12 font-semibold text-on-accent">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-14">
                    {entry.identity === localParticipant.identity ? `${entry.name} (You)` : entry.name}
                  </span>
                  {host ? <LowerHandButton identity={entry.identity} name={entry.name} /> : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        <section aria-labelledby="in-call-heading" className="flex flex-col gap-1">
          <h3 id="in-call-heading" className="px-2 text-12 font-semibold uppercase tracking-wide text-muted">
            In the meeting ({participants.length})
          </h3>
          <ul className="flex flex-col" data-testid="people-list">
            {sorted.map((participant) => (
              <PersonRow key={participant.identity} participant={participant} viewerRole={myRole} handOrder={hands.order.get(participant.identity)} />
            ))}
          </ul>
        </section>
      <TalkTimeCard />
    </div>
  );
}

function WaitingSection({ waiting }: { waiting: WaitingParticipant[] }) {
  const { code } = useCallInfo();
  const drop = useRemoveFromLobbyCache();
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(person: WaitingParticipant, decision: "admit" | "deny") {
    setBusy(person.userId);
    try {
      await decideLobby(code, person.userId, decision);
      drop(person.userId);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "That did not work. Try again.", "warning");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="waiting-heading" className="flex flex-col gap-1">
      <div className="flex items-center justify-between px-2">
        <h3 id="waiting-heading" className="text-12 font-semibold uppercase tracking-wide text-muted">
          Waiting to join ({waiting.length})
        </h3>
        {waiting.length > 1 ? (
          <Button size="sm" variant="ghost" onClick={() => void Promise.all(waiting.map((person) => decide(person, "admit")))}>
            Admit all
          </Button>
        ) : null}
      </div>
      <ul className="flex flex-col" data-testid="waiting-list">
        {waiting.map((person) => (
          <li key={person.userId} className="flex min-h-12 items-center gap-3 rounded-control px-2">
            <Avatar name={person.displayName} size="sm" className="bg-raised" />
            <span className="min-w-0 flex-1 truncate text-14">
              {person.displayName}
              {person.isGuest ? <span className="text-muted"> · Guest</span> : null}
            </span>
            <Button size="sm" variant="ghost" disabled={busy === person.userId} onClick={() => void decide(person, "deny")} aria-label={`Deny ${person.displayName}`}>
              Deny
            </Button>
            <Button size="sm" variant="accent" loading={busy === person.userId} onClick={() => void decide(person, "admit")} aria-label={`Admit ${person.displayName}`}>
              Admit
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function hostAction(code: string, identity: string, action: HostAction): Promise<void> {
  try {
    await api(`/meetings/${code}/participants/${encodeURIComponent(identity)}`, { method: "POST", body: action });
  } catch (error) {
    toast(error instanceof ApiError ? error.message : "That did not work. Try again.", "warning");
  }
}

function LowerHandButton({ identity, name }: { identity: string; name: string }) {
  const { code } = useCallInfo();
  return (
    <Button size="sm" variant="ghost" aria-label={`Lower ${name}'s hand`} onClick={() => void hostAction(code, identity, { action: "lower-hand" })}>
      Lower
    </Button>
  );
}

function PersonRow({ participant, viewerRole, handOrder }: { participant: Participant; viewerRole: ParticipantRole; handOrder: number | undefined }) {
  const { name, identity, metadata } = useParticipantInfo({ participant });
  const role = useRole(participant);
  const away = parseParticipantMetadata(metadata)?.away;
  const { breakouts } = useRoomState();
  const awayLabel = !away
    ? null
    : away.kind === "huddle"
      ? "In a huddle"
      : (breakouts?.rooms.find((room) => room.id === away.id)?.name ?? "Breakout room");
  const mic = useTrackMutedIndicator({ participant, source: Track.Source.Microphone });
  const label = roleLabel[role];
  const displayName = name || identity || participant.identity;
  const canModerate = isHostRole(viewerRole) && !participant.isLocal && role !== "host";

  return (
    <li className="flex min-h-12 items-center gap-2 rounded-control px-2 py-1 hover:bg-raised" data-testid="person-row" data-identity={identity}>
      <Avatar name={displayName} size="sm" className="mr-1 bg-raised" />
      {/* Labels sit under the name, so the name keeps its room beside the buttons. */}
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className="max-w-full truncate text-14">
          {displayName}
          {participant.isLocal ? <span className="text-muted"> (You)</span> : null}
        </span>
        {label || awayLabel ? (
          <span className="flex max-w-full flex-wrap gap-1">
            {label ? <Chip className={cn(role === "guest" && "text-muted")}>{label}</Chip> : null}
            {awayLabel ? <Chip className="text-accent-text">{awayLabel}</Chip> : null}
          </span>
        ) : null}
      </span>
      {handOrder !== undefined ? (
        <span className="flex items-center gap-1 text-13 text-accent-text" aria-label={`Hand raised, number ${handOrder}`}>
          <Hand aria-hidden className="size-4" />
          {handOrder}
        </span>
      ) : null}
      {mic.isMuted ? <MicOff aria-label="Muted" className="size-4 shrink-0 text-muted" /> : null}
      {!participant.isLocal && away?.kind !== "breakout" ? <HuddleButton identity={participant.identity} name={displayName} /> : null}
      {canModerate ? <PersonMenu participant={participant} role={role} name={displayName} muted={mic.isMuted} handRaised={handOrder !== undefined} /> : null}
    </li>
  );
}

/** Starts a private huddle with someone, or brings them into the one you are in. */
function HuddleButton({ identity, name }: { identity: string; name: string }) {
  const { code } = useCallInfo();
  const { active, busy, join } = useSideRooms();
  if (active?.ref.kind === "breakout") {
    return null;
  }

  async function invite() {
    try {
      const { huddleId } = await api<{ huddleId: string }>(`/meetings/${code}/huddles`, {
        method: "POST",
        body: { identity, ...(active ? { huddleId: active.ref.id } : {}) },
      });
      await join({ kind: "huddle", id: huddleId });
    } catch (error) {
      toast(error instanceof ApiError ? error.message : "Could not start the huddle.", "warning");
    }
  }

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={busy}
      aria-label={active ? `Invite ${name} to the huddle` : `Start a side huddle with ${name}`}
      title="Side huddle"
      icon={<Headphones aria-hidden className="size-4" />}
      onClick={() => void invite()}
    />
  );
}

const itemClass =
  "flex min-h-11 cursor-default select-none items-center gap-3 rounded-[10px] px-3 text-14 outline-none data-[highlighted]:bg-raised";

function PersonMenu({
  participant,
  role,
  name,
  muted,
  handRaised,
}: {
  participant: Participant;
  role: ParticipantRole;
  name: string;
  muted: boolean;
  handRaised: boolean;
}) {
  const { code } = useCallInfo();
  const act = (action: HostAction) => void hostAction(code, participant.identity, action);
  const camera = participant.getTrackPublication(Track.Source.Camera);
  const screen = participant.getTrackPublication(Track.Source.ScreenShare);
  const canSpeak = canSpeakOf(participant);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Actions for ${name}`} icon={<MoreVertical aria-hidden className="size-4" />} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="lumio-fade z-40 min-w-56 rounded-card border border-line bg-surface p-1.5 text-text shadow-float"
        >
          {!muted ? (
            <DropdownMenu.Item className={itemClass} onSelect={() => act({ action: "mute", kind: "audio" })}>
              Mute microphone
            </DropdownMenu.Item>
          ) : null}
          {camera && !camera.isMuted ? (
            <DropdownMenu.Item className={itemClass} onSelect={() => act({ action: "mute", kind: "video" })}>
              Stop their video
            </DropdownMenu.Item>
          ) : null}
          {screen ? (
            <DropdownMenu.Item className={itemClass} onSelect={() => act({ action: "mute", kind: "screen" })}>
              Stop their screen share
            </DropdownMenu.Item>
          ) : null}
          <DropdownMenu.Item className={itemClass} onSelect={() => act({ action: "allow-speak", allowed: !canSpeak })}>
            {canSpeak ? "Stop letting them unmute" : "Let them unmute"}
          </DropdownMenu.Item>
          {handRaised ? (
            <DropdownMenu.Item className={itemClass} onSelect={() => act({ action: "lower-hand" })}>
              Lower hand
            </DropdownMenu.Item>
          ) : null}
          {role !== "guest" ? (
            <DropdownMenu.Item
              className={itemClass}
              onSelect={() => act({ action: "set-role", role: role === "cohost" ? "participant" : "cohost" })}
            >
              {role === "cohost" ? "Remove co-host" : "Make co-host"}
            </DropdownMenu.Item>
          ) : null}
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item className={cn(itemClass, "text-danger")} onSelect={() => act({ action: "remove" })}>
            Remove from meeting
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
