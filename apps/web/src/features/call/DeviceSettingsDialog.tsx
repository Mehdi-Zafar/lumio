import { useLocalParticipant, useMediaDeviceSelect } from "@livekit/components-react";
import { Button, Dialog, DialogClose, SelectField } from "@lumio/ui";
import { Track, type LocalVideoTrack } from "livekit-client";
import { useState } from "react";
import { backgroundEffectsSupported, setBackground, type Background } from "@/features/media/background";
import { BackgroundPicker } from "@/features/media/BackgroundPicker";
import { loadDevicePrefs, saveDevicePrefs, type DevicePrefs } from "@/features/media/device-prefs";
import { supportsOutputSelection } from "@/features/media/use-devices";
import { toast } from "@/lib/toast";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/** Switch microphone, camera and speaker during a call; the choice is remembered for the next pre-join. */
export function DeviceSettingsDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Audio and video">
      {open ? <DeviceSelects /> : null}
      {open && backgroundEffectsSupported() ? <BackgroundSetting /> : null}
      <DialogClose asChild>
        <Button variant="accent" className="self-end">
          Done
        </Button>
      </DialogClose>
    </Dialog>
  );
}

function BackgroundSetting() {
  const { localParticipant } = useLocalParticipant();
  const [value, setValue] = useState(() => loadDevicePrefs().background);

  async function choose(background: Background) {
    setValue(background);
    saveDevicePrefs({ ...loadDevicePrefs(), background });
    // With the camera off there is nothing to change yet; the choice is applied when it starts.
    const track = localParticipant.getTrackPublication(Track.Source.Camera)?.track as LocalVideoTrack | undefined;
    if (!track) {
      return;
    }
    try {
      await setBackground(track, background);
    } catch {
      toast("That background could not be applied on this device.", "warning");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-14 font-semibold">Background</h3>
      <BackgroundPicker value={value} onChange={(background) => void choose(background)} />
    </div>
  );
}

function DeviceSelects() {
  return (
    <div className="flex flex-col gap-4">
      <DeviceSelect kind="audioinput" label="Microphone" prefKey="audioDeviceId" />
      <DeviceSelect kind="videoinput" label="Camera" prefKey="videoDeviceId" />
      {supportsOutputSelection() ? <DeviceSelect kind="audiooutput" label="Speaker" prefKey="speakerDeviceId" /> : null}
    </div>
  );
}

function DeviceSelect({
  kind,
  label,
  prefKey,
}: {
  kind: MediaDeviceKind;
  label: string;
  prefKey: keyof Pick<DevicePrefs, "audioDeviceId" | "videoDeviceId" | "speakerDeviceId">;
}) {
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind, requestPermissions: false });
  const options = devices
    .filter((device) => device.deviceId !== "")
    .map((device, index) => ({ value: device.deviceId, label: device.label || `${label} ${index + 1}` }));

  async function choose(deviceId: string) {
    try {
      await setActiveMediaDevice(deviceId, { exact: true });
      saveDevicePrefs({ ...loadDevicePrefs(), [prefKey]: deviceId });
    } catch {
      toast(`That ${label.toLowerCase()} could not be used.`, "warning");
    }
  }

  return (
    <SelectField
      label={label}
      value={activeDeviceId || options[0]?.value || ""}
      onChange={(event) => void choose(event.target.value)}
      options={options.length > 0 ? options : [{ value: "", label: `No ${label.toLowerCase()} found` }]}
      disabled={options.length === 0}
    />
  );
}
