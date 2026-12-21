import { Captions, Check, Circle, FileText, Sparkles, Square } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";
import { useCaptions, type CaptionSize } from "@/features/captions/caption-store";
import { useCaptureControls } from "./use-capture-controls";

const captionSizes: Array<{ value: CaptionSize; label: string }> = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

/** A menu entry that says why it cannot be used, when it cannot. */
function CaptureItem({
  itemClass,
  icon,
  label,
  reason,
  onSelect,
}: {
  itemClass: string;
  icon: ReactNode;
  label: string;
  reason: string | null;
  onSelect: () => void;
}) {
  return (
    <DropdownMenu.Item className={itemClass} disabled={reason !== null} onSelect={onSelect}>
      {icon}
      <span className="flex flex-col">
        <span>{label}</span>
        {reason ? <span className="text-12 text-muted">{reason}</span> : null}
      </span>
    </DropdownMenu.Item>
  );
}

/** Recording, transcription, assistant and caption entries of the dock's More menu. */
export function RecordingMenuItems({ itemClass }: { itemClass: string }) {
  const controls = useCaptureControls();
  const { recording, transcription, assistant, canControl, encrypted, transcriptionOffered, assistantOffered } = controls;
  const captions = useCaptions();

  return (
    <>
      {canControl ? (
        <>
          <CaptureItem
            itemClass={itemClass}
            icon={recording ? <Square aria-hidden className="size-4 text-danger" /> : <Circle aria-hidden className="size-4 text-danger" />}
            label={recording ? "Stop recording" : "Start recording"}
            reason={controls.recordingBlocked}
            onSelect={() => void controls.toggleRecording()}
          />
          {transcriptionOffered ? (
            <CaptureItem
              itemClass={itemClass}
              icon={<FileText aria-hidden className="size-4" />}
              label={transcription ? "Stop transcription" : "Start transcription"}
              reason={controls.transcriptionBlocked}
              onSelect={() => void controls.toggleTranscription()}
            />
          ) : null}
          {assistantOffered ? (
            <CaptureItem
              itemClass={itemClass}
              icon={<Sparkles aria-hidden className="size-4" />}
              label={assistant ? "Turn off AI assistant" : "Turn on AI assistant"}
              reason={controls.assistantBlocked}
              onSelect={() => void controls.toggleAssistant()}
            />
          ) : null}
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
      ) : transcriptionOffered ? (
        <DropdownMenu.Item className={itemClass} disabled>
          <Captions aria-hidden className="size-4" />
          <span className="flex flex-col">
            <span>Captions</span>
            <span className="text-12 text-muted">{encrypted ? "Not available in encrypted meetings" : canControl ? "Start transcription to see them" : "A host can turn on transcription"}</span>
          </span>
        </DropdownMenu.Item>
      ) : null}
      <DropdownMenu.Separator className="my-1 h-px bg-line" />
    </>
  );
}
