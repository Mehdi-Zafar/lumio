import { describePresent, describeRecurrence, DisplayName, nextOccurrence, type MeetingSummary } from "@lumio/shared";
import { Avatar, Button, Chip, cn, SelectField, Spinner, TextField, tileColorClass } from "@lumio/ui";
import type { LocalAudioTrack, LocalVideoTrack } from "livekit-client";
import { Lock, Mic, MicOff, Sparkles, SwitchCamera, Video, VideoOff } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useState, type FormEvent } from "react";
import { FormError } from "@/components/AuthLayout";
import { keyCheck, keyFrom, rememberKey } from "@/features/encryption/keys";
import { encryptionSupported } from "@/features/encryption/room";
import { backgroundEffectsSupported, setBackground, type Background } from "@/features/media/background";
import { BackgroundPicker } from "@/features/media/BackgroundPicker";
import { facesAway, flipCamera, useCanFlipCamera } from "@/features/media/camera-flip";
import { loadDevicePrefs, saveDevicePrefs } from "@/features/media/device-prefs";
import { describeMediaProblem } from "@/features/media/media-errors";
import { runNetworkCheck, type NetworkResult } from "@/features/media/network-check";
import { useAudioLevel } from "@/features/media/use-audio-level";
import { supportsOutputSelection, useDevices } from "@/features/media/use-devices";
import { usePreviewTracks } from "@/features/media/use-preview-tracks";
import { VideoPreview } from "@/features/media/VideoPreview";
import { formatWhen } from "@/lib/format";
import { toast } from "@/lib/toast";

export type JoinChoices = {
  displayName: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  audioDeviceId: string | undefined;
  videoDeviceId: string | undefined;
  speakerDeviceId: string | undefined;
  passcode: string | undefined;
  /** The key of an end-to-end encrypted meeting; null otherwise. Stays in this browser. */
  encryptionKey: string | null;
  /** Live preview tracks handed to the call so it starts instantly without re-opening devices. */
  audioTrack: LocalAudioTrack | undefined;
  videoTrack: LocalVideoTrack | undefined;
};

type Props = {
  summary: MeetingSummary;
  /** The meeting key from the invite link or an earlier visit, for an encrypted meeting. */
  initialKey: string | null;
  /** Guests type a name; account holders join under their account name. */
  askName: boolean;
  defaultName: string;
  joining: boolean;
  error: string | null;
  /** Show the passcode field (the meeting has one and the viewer is not a host). */
  needsPasscode: boolean;
  passcodeError: string | undefined;
  /** Bumped after a failed join: the handed-off preview tracks were stopped, so start fresh ones. */
  failedAttempts: number;
  onJoin: (choices: JoinChoices) => void;
};

export function PreJoin({ summary, initialKey, askName, defaultName, joining, error, needsPasscode, passcodeError, failedAttempts, onJoin }: Props) {
  const [prefs, setPrefs] = useState(loadDevicePrefs);
  const [name, setName] = useState(defaultName);
  const [nameError, setNameError] = useState<string | undefined>();
  const [passcode, setPasscode] = useState("");
  const encryption = useMeetingKey(summary, initialKey);
  const preview = usePreviewTracks(prefs);
  const level = useAudioLevel(preview.audio.track?.mediaStreamTrack);
  const effectsSupported = backgroundEffectsSupported();
  // Bumped after turning the camera round, so the preview's mirroring is worked out again.
  const [flips, setFlips] = useState(0);

  // Device labels are only readable after permission is granted, so refresh lists once tracks start.
  const permissionKey = `${Boolean(preview.audio.track)}-${Boolean(preview.video.track)}`;
  const microphones = useDevices("audioinput", permissionKey);
  const cameras = useDevices("videoinput", permissionKey);
  const speakers = useDevices("audiooutput", permissionKey);

  useEffect(() => saveDevicePrefs(prefs), [prefs]);

  const { retry } = preview;
  useEffect(() => {
    if (failedAttempts > 0) {
      retry();
    }
  }, [failedAttempts, retry]);

  useEffect(() => {
    const track = preview.video.track;
    if (track && effectsSupported) {
      setBackground(track, prefs.background).catch(() => {
        toast("That background could not be applied on this device.", "warning");
        setPrefs((current) => ({ ...current, background: "none" }));
      });
    }
  }, [preview.video.track, prefs.background, effectsSupported]);

  const canFlip = useCanFlipCamera(permissionKey);

  async function flip() {
    const track = preview.video.track;
    if (!track) {
      return;
    }
    try {
      await flipCamera(track);
      setFlips((count) => count + 1);
    } catch {
      toast("The other camera could not start.", "warning");
    }
  }

  const network = useNetworkCheck();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsedName = DisplayName.safeParse(name);
    if (askName && !parsedName.success) {
      setNameError(parsedName.error.issues[0]?.message);
      return;
    }
    setNameError(undefined);
    let encryptionKey: string | null = null;
    if (encryption.required) {
      encryptionKey = await encryption.verify();
      if (!encryptionKey) {
        return;
      }
    }
    onJoin({
      displayName: parsedName.success ? parsedName.data : defaultName,
      // A track that is still starting is acquired by the call itself; only a real device problem turns it off.
      audioEnabled: prefs.audioEnabled && !preview.audio.problem,
      videoEnabled: prefs.videoEnabled && !preview.video.problem,
      audioDeviceId: prefs.audioDeviceId,
      videoDeviceId: prefs.videoDeviceId,
      speakerDeviceId: prefs.speakerDeviceId,
      passcode: needsPasscode ? passcode.trim() : undefined,
      encryptionKey,
      audioTrack: preview.audio.handOff(),
      videoTrack: preview.video.handOff(),
    });
  }

  const videoProblem = prefs.videoEnabled ? preview.video.problem : undefined;
  const audioProblem = prefs.audioEnabled ? preview.audio.problem : undefined;

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[1440px] items-center gap-8 pad-screen py-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12 lg:px-20">
      <section aria-label="Camera preview" className="flex flex-col items-center gap-4">
        <div
          className={cn(
            "relative grid aspect-video w-full place-items-center overflow-hidden rounded-tile",
            tileColorClass("self-preview-3"),
          )}
        >
          {preview.video.track && prefs.videoEnabled ? (
            <VideoPreview key={flips} track={preview.video.track} mirrored={!facesAway(preview.video.track)} className="size-full object-cover" />
          ) : preview.video.starting ? (
            <Spinner label="Starting camera" className="size-8 text-muted" />
          ) : (
            <Avatar name={name || "You"} label="You" size="xl" className="size-28 sm:size-36" />
          )}
          <Chip className="absolute bottom-3 left-3">Camera preview</Chip>
          {preview.audio.track && prefs.audioEnabled ? <LevelMeter level={level} /> : null}
        </div>

        <div className="flex flex-wrap justify-center gap-2.5">
          <Button
            onClick={() => setPrefs((p) => ({ ...p, audioEnabled: !p.audioEnabled }))}
            icon={prefs.audioEnabled ? <Mic aria-hidden className="size-5" /> : <MicOff aria-hidden className="size-5" />}
            size="lg"
          >
            {prefs.audioEnabled ? "Mic on" : "Mic off"}
          </Button>
          <Button
            onClick={() => setPrefs((p) => ({ ...p, videoEnabled: !p.videoEnabled }))}
            icon={prefs.videoEnabled ? <Video aria-hidden className="size-5" /> : <VideoOff aria-hidden className="size-5" />}
            size="lg"
          >
            {prefs.videoEnabled ? "Camera on" : "Camera off"}
          </Button>
          {effectsSupported ? (
            <BackgroundMenu
              value={prefs.background}
              onChange={(background) => setPrefs((p) => ({ ...p, background }))}
              disabled={!prefs.videoEnabled || !preview.video.track}
            />
          ) : null}
          {canFlip ? (
            <Button
              size="lg"
              disabled={!prefs.videoEnabled || !preview.video.track}
              onClick={() => void flip()}
              icon={<SwitchCamera aria-hidden className="size-5" />}
            >
              Flip camera
            </Button>
          ) : null}
        </div>

        {videoProblem || audioProblem ? (
          <div role="alert" className="flex max-w-xl flex-col items-center gap-2 text-center text-14 text-muted">
            {videoProblem ? <p>{describeMediaProblem("camera", videoProblem)}</p> : null}
            {audioProblem ? <p>{describeMediaProblem("microphone", audioProblem)}</p> : null}
            <Button size="sm" variant="ghost" onClick={preview.retry}>
              Try again
            </Button>
          </div>
        ) : null}
      </section>

      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5" noValidate>
        <p className="font-display text-22 text-accent-text">Lumio</p>
        <h1 className="text-40 leading-tight">Ready to join {summary.title}?</h1>
        <p className="text-16 text-muted" aria-live="polite">
          {describePresent(summary.present)}
        </p>
        <ScheduleLine summary={summary} />

        {askName ? (
          <TextField
            label="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            error={nameError}
            maxLength={60}
            autoFocus
          />
        ) : null}

        {needsPasscode ? (
          <TextField
            label="Meeting passcode"
            value={passcode}
            onChange={(event) => setPasscode(event.target.value)}
            autoComplete="off"
            error={passcodeError}
            maxLength={64}
            autoFocus={!askName}
          />
        ) : null}

        <SelectField
          label="Microphone"
          value={prefs.audioDeviceId ?? microphones[0]?.value ?? ""}
          onChange={(event) => setPrefs((p) => ({ ...p, audioDeviceId: event.target.value }))}
          options={microphones.length > 0 ? microphones : [{ value: "", label: "No microphone found" }]}
          disabled={microphones.length === 0}
        />
        <SelectField
          label="Camera"
          value={prefs.videoDeviceId ?? cameras[0]?.value ?? ""}
          onChange={(event) => setPrefs((p) => ({ ...p, videoDeviceId: event.target.value }))}
          options={cameras.length > 0 ? cameras : [{ value: "", label: "No camera found" }]}
          disabled={cameras.length === 0}
        />
        {supportsOutputSelection() ? (
          <SelectField
            label="Speaker"
            value={prefs.speakerDeviceId ?? "default"}
            onChange={(event) => setPrefs((p) => ({ ...p, speakerDeviceId: event.target.value }))}
            options={[
              { value: "default", label: "System default" },
              ...speakers.filter((speaker) => speaker.value !== "default"),
            ]}
          />
        ) : null}

        {encryption.required ? <EncryptionSetup {...encryption} /> : null}

        <NetworkStatus result={network} />
        <FormError message={error} />
        <ConsentLine
          recording={summary.recording}
          transcription={summary.settings.transcription}
          assistant={summary.settings.assistant}
        />

        <Button type="submit" variant="accent" size="lg" loading={joining} disabled={encryption.required && !encryption.supported} className="w-full">
          Join meeting
        </Button>
      </form>
    </main>
  );
}

function BackgroundMenu({ value, onChange, disabled }: { value: Background; onChange: (value: Background) => void; disabled: boolean }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button size="lg" pressed={value !== "none"} disabled={disabled} icon={<Sparkles aria-hidden className="size-5" />}>
          Background
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          collisionPadding={8}
          aria-label="Choose a background"
          className="lumio-fade z-40 w-[min(360px,calc(100vw-24px))] rounded-card border border-line bg-surface p-3 text-text shadow-float"
        >
          <BackgroundPicker value={value} onChange={onChange} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ScheduleLine({ summary }: { summary: MeetingSummary }) {
  if (!summary.schedule) {
    return null;
  }
  const next = nextOccurrence(summary.schedule, new Date());
  const repeats = describeRecurrence(summary.schedule);
  return (
    <p className="text-14 text-muted">
      Scheduled for {formatWhen(next ?? new Date(summary.schedule.startsAt))}
      {repeats ? ` · ${repeats}` : ""}
    </p>
  );
}

/** Said before joining, so nobody is recorded without knowing. */
function ConsentLine({ recording, transcription, assistant }: { recording: boolean; transcription: boolean; assistant: boolean }) {
  if (!recording && !transcription) {
    return null;
  }
  const what = recording && transcription ? "recorded and transcribed" : recording ? "recorded" : "transcribed";
  return (
    <p role="note" className="rounded-card border border-accent bg-surface px-4 py-3 text-14">
      This meeting is being {what}. {assistant ? "An AI assistant reads what is said and written. " : ""}If you join, you will be
      included.
    </p>
  );
}

/** The key of an encrypted meeting: taken from the link, or pasted in, and checked before joining. */
function useMeetingKey(summary: MeetingSummary, initialKey: string | null) {
  const [value, setValue] = useState(initialKey ?? "");
  const [error, setError] = useState<string | undefined>();
  const check = summary.settings.encryptionCheck;

  async function verify(): Promise<string | null> {
    const key = keyFrom(value);
    if (!key || (await keyCheck(key)) !== check) {
      setError(value.trim() ? "That is not this meeting's key." : "Paste the invite link or the key to join.");
      return null;
    }
    setError(undefined);
    rememberKey(summary.code, key);
    return key;
  }

  return {
    required: summary.settings.encrypted,
    supported: encryptionSupported(),
    /** The link brought the right-looking key, so there is nothing to type. */
    fromLink: initialKey !== null && !error,
    value,
    setValue,
    error,
    verify,
  };
}

function EncryptionSetup({ supported, fromLink, value, setValue, error }: ReturnType<typeof useMeetingKey>) {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-teal bg-surface px-4 py-3">
      <p className="flex items-center gap-2 text-14 font-semibold">
        <Lock aria-hidden className="size-4 text-teal" />
        End-to-end encrypted
      </p>
      <p className="text-13 text-muted">
        Voices, video and shared screens are readable only with the meeting's key. Recording, transcription and the AI assistant are
        unavailable.
      </p>
      {!supported ? (
        <p role="alert" className="text-14 font-semibold text-danger">
          This browser cannot join encrypted meetings. Try a current version of Chrome, Edge, Firefox or Safari.
        </p>
      ) : fromLink ? (
        <p className="text-13 text-muted">The key came with your link.</p>
      ) : (
        <TextField
          label="Meeting key or full invite link"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="off"
          error={error}
        />
      )}
    </div>
  );
}

function LevelMeter({ level }: { level: number }) {
  const bars = 5;
  return (
    <div
      role="meter"
      aria-label="Microphone level"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
      className="absolute bottom-3 right-3 flex h-7 items-end gap-1 rounded-[8px] bg-chip px-2 py-1.5"
    >
      {Array.from({ length: bars }, (_, index) => (
        <span
          key={index}
          className={cn(
            "w-1 rounded-full transition-colors duration-100",
            level * bars > index ? "bg-teal" : "bg-line",
          )}
          style={{ height: `${30 + index * 17}%` }}
        />
      ))}
    </div>
  );
}

function useNetworkCheck(): NetworkResult | "checking" | "failed" {
  const [result, setResult] = useState<NetworkResult | "checking" | "failed">("checking");
  useEffect(() => {
    const controller = new AbortController();
    runNetworkCheck(controller.signal)
      .then(setResult)
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setResult("failed");
        }
      });
    return () => controller.abort();
  }, []);
  return result;
}

function NetworkStatus({ result }: { result: NetworkResult | "checking" | "failed" }) {
  if (result === "checking") {
    return (
      <p className="flex items-center gap-2 text-14 text-muted" role="status">
        <Spinner /> Checking your network…
      </p>
    );
  }
  if (result === "failed") {
    return (
      <p className="text-14 font-semibold text-danger" role="status">
        We could not reach Lumio. Check your connection.
      </p>
    );
  }
  const tone = result.verdict === "good" ? "text-teal" : result.verdict === "fair" ? "text-accent-text" : "text-danger";
  return (
    <p className={cn("text-14 font-semibold", tone)} role="status" title={`${Math.round(result.latencyMs)} ms round trip`}>
      {result.message}
    </p>
  );
}
