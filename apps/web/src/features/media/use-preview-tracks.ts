import { createLocalAudioTrack, createLocalVideoTrack, type LocalAudioTrack, type LocalVideoTrack } from "livekit-client";
import { useCallback, useEffect, useRef, useState } from "react";
import { classifyMediaError, type MediaProblem } from "./media-errors";

export const AUDIO_CAPTURE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as const;
export const VIDEO_CAPTURE = { resolution: { width: 1280, height: 720, frameRate: 30 } } as const;

type Kind = "audio" | "video";

type TrackState<T> = { track: T | undefined; problem: MediaProblem | undefined; starting: boolean };

/**
 * Creates one local track (camera or microphone) for the pre-join preview and keeps it in step with the
 * enabled flag and chosen device. `handOff()` gives the live track to the call so it is not stopped here.
 */
function usePreviewTrack<T extends LocalAudioTrack | LocalVideoTrack>(
  kind: Kind,
  enabled: boolean,
  deviceId: string | undefined,
  retryKey: number,
): TrackState<T> & { handOff: () => T | undefined } {
  const [state, setState] = useState<TrackState<T>>({ track: undefined, problem: undefined, starting: enabled });
  const handedOff = useRef<T | undefined>(undefined);
  const current = useRef<T | undefined>(undefined);

  useEffect(() => {
    if (!enabled) {
      setState({ track: undefined, problem: undefined, starting: false });
      return;
    }
    let cancelled = false;
    let created: T | undefined;
    setState((previous) => ({ ...previous, starting: true, problem: undefined }));

    const start = async () => {
      try {
        const device = deviceId ? { deviceId } : {};
        const track =
          kind === "video"
            ? await createLocalVideoTrack({ ...VIDEO_CAPTURE, ...device })
            : await createLocalAudioTrack({ ...AUDIO_CAPTURE, ...device });
        created = track as T;
        if (cancelled) {
          track.stop();
          return;
        }
        current.current = created;
        setState({ track: created, problem: undefined, starting: false });
      } catch (error) {
        if (!cancelled) {
          setState({ track: undefined, problem: classifyMediaError(error), starting: false });
        }
      }
    };
    void start();

    return () => {
      cancelled = true;
      if (created && handedOff.current !== created) {
        created.stop();
      }
      current.current = undefined;
    };
  }, [kind, enabled, deviceId, retryKey]);

  const handOff = useCallback(() => {
    handedOff.current = current.current;
    return current.current;
  }, []);

  return { ...state, handOff };
}

export type PreviewChoices = {
  audioEnabled: boolean;
  videoEnabled: boolean;
  audioDeviceId?: string | undefined;
  videoDeviceId?: string | undefined;
};

export function usePreviewTracks(choices: PreviewChoices) {
  const [retryKey, setRetryKey] = useState(0);
  const video = usePreviewTrack<LocalVideoTrack>("video", choices.videoEnabled, choices.videoDeviceId, retryKey);
  const audio = usePreviewTrack<LocalAudioTrack>("audio", choices.audioEnabled, choices.audioDeviceId, retryKey);
  const retry = useCallback(() => setRetryKey((key) => key + 1), []);
  return { video, audio, retry };
}
