import { log, type stt, type VAD } from "@livekit/agents";
import {
  RoomEvent,
  TrackKind,
  TrackSource,
  type RemoteAudioTrack,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type Room,
  type TrackPublication,
} from "@livekit/rtc-node";
import { DATA_TOPICS, parseRoomState, type CaptionMessage } from "@lumio/shared";
import type { Config } from "./config";
import { SpeakerPipeline } from "./speaker";
import { Uploader } from "./uploader";

const encoder = new TextEncoder();

const isMicrophone = (publication: TrackPublication) =>
  publication.kind === TrackKind.KIND_AUDIO && publication.source === TrackSource.SOURCE_MICROPHONE;

/**
 * Transcribes every microphone in a connected room while the meeting has transcription on. `onFinished` runs
 * when a host switches it off, after the last lines have been delivered.
 */
export async function transcribeRoom(deps: {
  room: Room;
  meetingId: string;
  vad: VAD;
  recognizer: stt.STT;
  config: Config;
  onFinished: () => void;
}): Promise<() => Promise<void>> {
  const { room, meetingId, vad, recognizer, config, onFinished } = deps;
  const uploader = new Uploader(config, meetingId, (await room.getSid()) ?? meetingId);
  const pipelines = new Map<string, SpeakerPipeline>();
  /** Speakers who have gone, or muted for good, whose last line may still be being transcribed. */
  const ending = new Set<Promise<void>>();
  let stopping: Promise<void> | null = null;

  function publishCaption(caption: CaptionMessage): void {
    void room.localParticipant
      ?.publishData(encoder.encode(JSON.stringify(caption)), { reliable: true, topic: DATA_TOPICS.caption })
      .catch(() => log().warn("caption could not be sent"));
  }

  function listen(track: RemoteTrack, publication: RemoteTrackPublication, participant: RemoteParticipant): void {
    const sid = publication.sid;
    if (!sid || stopping || !isMicrophone(publication) || pipelines.has(sid)) {
      return;
    }
    const speakerName = (participant.name || participant.identity).slice(0, 60);
    const pipeline = new SpeakerPipeline(track as RemoteAudioTrack, vad, recognizer, (line) => {
      publishCaption({ id: line.id, speakerId: participant.identity, speakerName, text: line.text });
      uploader.add({
        id: line.id,
        speakerId: participant.identity,
        speakerName,
        text: line.text,
        startedAt: line.startedAt.toISOString(),
        endedAt: line.endedAt.toISOString(),
      });
    });
    pipelines.set(sid, pipeline);
  }

  async function drop(sid: string): Promise<void> {
    const pipeline = pipelines.get(sid);
    if (!pipeline) {
      return;
    }
    pipelines.delete(sid);
    const stopped = pipeline.stop();
    ending.add(stopped);
    await stopped.finally(() => ending.delete(stopped));
  }

  const subscribe = (publication: RemoteTrackPublication) => {
    if (isMicrophone(publication)) {
      publication.setSubscribed(true);
    }
  };

  /** Delivers what is left, then reports that this job is done. */
  function stop(): Promise<void> {
    stopping ??= (async () => {
      await Promise.all([...pipelines.keys()].map(drop));
      await Promise.all(ending);
      await uploader.drain();
    })();
    return stopping;
  }

  const finishIfOff = () => {
    if (!parseRoomState(room.metadata).transcription) {
      void stop().then(onFinished);
    }
  };

  room
    .on(RoomEvent.TrackPublished, (publication) => subscribe(publication))
    .on(RoomEvent.TrackSubscribed, listen)
    .on(RoomEvent.TrackUnsubscribed, (_track, publication) => void drop(publication.sid ?? ""))
    .on(RoomEvent.TrackMuted, (publication) => pipelines.get(publication.sid ?? "")?.cut())
    .on(RoomEvent.RoomMetadataChanged, finishIfOff);

  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.trackPublications.values()) {
      subscribe(publication);
      if (publication.track) {
        listen(publication.track, publication, participant);
      }
    }
  }
  finishIfOff();
  return stop;
}
