import { useLocalParticipant } from "@livekit/components-react";
import { isHostRole } from "@lumio/shared";
import { Captions, Check, Circle, FileText, Square } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useCaptions, type CaptionSize } from "@/features/captions/caption-store";
import { useCallInfo } from "@/features/call/call-context";
import { useRole } from "@/features/call/use-participant-state";
import { authClient, isGuest } from "@/lib/auth-client";
import { useAppConfig } from "@/lib/use-app-config";
import { toast } from "@/lib/toast";
import { useConsent } from "./consent-store";
import { setTranscription, startRecording, stopRecording, useRoomState } from "./room-state";

const captionSizes: Array<{ value: CaptionSize; label: string }> = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

/** Recording, transcription and caption entries of the dock's More menu. */
export function RecordingMenuItems({ itemClass }: { itemClass: string }) {
  const { code } = useCallInfo();
  const { localParticipant } = useLocalParticipant();
  const role = useRole(localParticipant);
  const session = authClient.useSession();
  const available = useAppConfig().data?.transcription === true;
  const { recording, transcription } = useRoomState();
  const acknowledge = useConsent((state) => state.acknowledge);
  const captions = useCaptions();
  // Guests can be made co-host to keep a meeting running, but recording it needs an account.
  const canControl = isHostRole(role) && Boolean(session.data) && !isGuest(session.data);

  async function toggleRecording() {
    if (recording) {
      if (await stopRecording(code)) {
        toast("Recording stopped. It will appear on the meeting page shortly.", "success");
      }
      return;
    }
    // You asked for it, so you are not asked to consent to it.
    acknowledge({ recording: true });
    await startRecording(code);
  }

  async function toggleTranscription() {
    if (!transcription) {
      acknowledge({ transcription: true });
      captions.setVisible(true);
    }
    await setTranscription(code, !transcription);
  }

  return (
    <>
      {canControl ? (
        <>
          <DropdownMenu.Item className={itemClass} onSelect={() => void toggleRecording()}>
            {recording ? <Square aria-hidden className="size-4 text-danger" /> : <Circle aria-hidden className="size-4 text-danger" />}
            {recording ? "Stop recording" : "Start recording"}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={itemClass} disabled={!available && !transcription} onSelect={() => void toggleTranscription()}>
            <FileText aria-hidden className="size-4" />
            <span className="flex flex-col">
              <span>{transcription ? "Stop transcription" : "Start transcription"}</span>
              {!available && !transcription ? <span className="text-12 text-muted">Not set up on this server</span> : null}
            </span>
          </DropdownMenu.Item>
        </>
      ) : null}
      {transcription ? (
        <>
          <DropdownMenu.CheckboxItem className={itemClass} checked={captions.visible} onCheckedChange={captions.setVisible}>
            <span className="grid size-4 place-items-center">
              <DropdownMenu.ItemIndicator>
                <Check aria-hidden className="size-4" />
              </DropdownMenu.ItemIndicator>
            </span>
            Show captions
          </DropdownMenu.CheckboxItem>
          {captions.visible ? (
            <DropdownMenu.RadioGroup
              aria-label="Caption size"
              value={captions.size}
              onValueChange={(value) => captions.setSize(value as CaptionSize)}
              className="flex gap-1 px-1 pb-1"
            >
              {captionSizes.map((size) => (
                <DropdownMenu.RadioItem
                  key={size.value}
                  value={size.value}
                  className="grid min-h-11 flex-1 cursor-default place-items-center rounded-[10px] bg-raised px-2 text-13 outline-none data-[highlighted]:bg-raised-hover data-[state=checked]:bg-accent data-[state=checked]:text-on-accent"
                >
                  {size.label}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          ) : null}
        </>
      ) : (
        <DropdownMenu.Item className={itemClass} disabled>
          <Captions aria-hidden className="size-4" />
          <span className="flex flex-col">
            <span>Captions</span>
            <span className="text-12 text-muted">{canControl ? "Start transcription to see them" : "A host can turn on transcription"}</span>
          </span>
        </DropdownMenu.Item>
      )}
      <DropdownMenu.Separator className="my-1 h-px bg-line" />
    </>
  );
}
