import { useMediaDeviceSelect } from "@livekit/components-react";
import { Button, Dialog, DialogClose, SelectField } from "@lumio/ui";
import { loadDevicePrefs, saveDevicePrefs, type DevicePrefs } from "@/features/media/device-prefs";
import { supportsOutputSelection } from "@/features/media/use-devices";
import { toast } from "@/lib/toast";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/** Switch microphone, camera and speaker during a call; the choice is remembered for the next pre-join. */
export function DeviceSettingsDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Audio and video">
      {open ? <DeviceSelects /> : null}
      <DialogClose asChild>
        <Button variant="accent" className="self-end">
          Done
        </Button>
      </DialogClose>
    </Dialog>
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
