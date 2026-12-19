import { useRoomContext } from "@livekit/components-react";
import { Button, Dialog } from "@lumio/ui";
import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";
import { useConsent } from "./consent-store";
import { useRoomState } from "./room-state";

/**
 * Tells everyone, including late joiners and guests, when the call starts being recorded or transcribed, or the
 * AI assistant is turned on.
 */
export function ConsentNotice() {
  const room = useRoomContext();
  const { recording, recordingFailed, transcription, assistant } = useRoomState();
  const known = useConsent((state) => state.known);
  const acknowledge = useConsent((state) => state.acknowledge);
  const forgetStopped = useConsent((state) => state.forgetStopped);

  // Only for a recording this person saw running, so joining after a failure says nothing.
  const wasRecording = useRef(recording);
  useEffect(() => {
    if (wasRecording.current && !recording && recordingFailed) {
      toast("Recording failed and nothing was saved. The host can start it again.", "warning");
    }
    wasRecording.current = recording;
  }, [recording, recordingFailed]);

  useEffect(() => {
    forgetStopped({ recording, transcription, assistant });
  }, [recording, transcription, assistant, forgetStopped]);

  const newCapture = (recording && !known.recording) || (transcription && !known.transcription);
  const open = newCapture || (assistant && !known.assistant);
  const what = recording && transcription ? "recorded and transcribed" : recording ? "recorded" : "transcribed";
  const title = newCapture ? `This meeting is being ${what}` : "The AI assistant is on";

  useEffect(() => {
    if (open) {
      announce(title);
    }
  }, [open, title]);

  const accept = () => acknowledge({ recording, transcription, assistant });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          accept();
        }
      }}
      title={title}
      description={
        <>
          {recording ? "Video, audio and shared screens are being saved. " : null}
          {transcription ? "What you say is written down, shown as captions and saved. " : null}
          {assistant
            ? "An AI assistant reads what is said and written here, to suggest decisions and tasks, catch people up and summarise the meeting. "
            : null}
          People in the meeting can see it afterwards on the meeting page. If you do not agree, leave the meeting.
        </>
      }
    >
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => void room.disconnect()}>
          Leave meeting
        </Button>
        <Button variant="accent" onClick={accept} autoFocus>
          Got it
        </Button>
      </div>
    </Dialog>
  );
}
