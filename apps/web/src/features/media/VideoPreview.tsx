import type { LocalVideoTrack } from "livekit-client";
import { useEffect, useRef } from "react";

/** Renders a local camera track, mirrored like a mirror unless it is the camera facing away. */
export function VideoPreview({ track, mirrored = true, className }: { track: LocalVideoTrack; mirrored?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    track.attach(element);
    return () => {
      track.detach(element);
    };
  }, [track]);
  return <video ref={ref} muted playsInline autoPlay className={className} style={mirrored ? { transform: "scaleX(-1)" } : undefined} />;
}
