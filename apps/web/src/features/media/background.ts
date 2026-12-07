import { BackgroundProcessor, supportsBackgroundProcessors, type BackgroundProcessorWrapper } from "@livekit/track-processors";
import type { LocalVideoTrack } from "livekit-client";

export function backgroundEffectsSupported(): boolean {
  return supportsBackgroundProcessors();
}

const processors = new WeakMap<LocalVideoTrack, BackgroundProcessorWrapper>();

/** Turns background blur on or off for a camera track. The processor travels with the track when published. */
export async function setBlur(track: LocalVideoTrack, enabled: boolean): Promise<void> {
  const existing = processors.get(track);
  if (enabled) {
    if (existing) {
      await existing.switchTo({ mode: "background-blur", blurRadius: 12 });
      return;
    }
    const processor = BackgroundProcessor({ mode: "background-blur", blurRadius: 12 });
    processors.set(track, processor);
    await track.setProcessor(processor);
    return;
  }
  if (existing) {
    processors.delete(track);
    await track.stopProcessor();
  }
}
