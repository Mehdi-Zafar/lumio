import { useEffect, useState } from "react";

export type DeviceOption = { value: string; label: string };

const fallbackLabels: Record<MediaDeviceKind, string> = {
  audioinput: "Microphone",
  videoinput: "Camera",
  audiooutput: "Speaker",
};

/** Lists media devices of one kind and keeps the list fresh when devices are plugged in or out. */
export function useDevices(kind: MediaDeviceKind, refreshKey: unknown = null): DeviceOption[] {
  const [devices, setDevices] = useState<DeviceOption[]>([]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    let cancelled = false;
    const load = async () => {
      const all = await navigator.mediaDevices.enumerateDevices();
      const ofKind = all.filter((device) => device.kind === kind && device.deviceId !== "");
      const options = ofKind.map((device, index) => ({
        value: device.deviceId,
        label: device.label || `${fallbackLabels[kind]} ${index + 1}`,
      }));
      if (!cancelled) {
        setDevices(options);
      }
    };
    void load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener("devicechange", load);
    };
  }, [kind, refreshKey]);

  return devices;
}

/** Output device selection needs setSinkId, which some browsers (notably iOS Safari) lack. */
export function supportsOutputSelection(): boolean {
  return typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
}
