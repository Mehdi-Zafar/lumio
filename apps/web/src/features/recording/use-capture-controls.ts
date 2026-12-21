import { useLocalParticipant } from "@livekit/components-react";
import { isHostRole } from "@lumio/shared";
import { useCaptions } from "@/features/captions/caption-store";
import { useCallInfo } from "@/features/call/call-context";
import { useRole } from "@/features/call/use-participant-state";
import { authClient, isGuest } from "@/lib/auth-client";
import { toast } from "@/lib/toast";
import { useAppConfig } from "@/lib/use-app-config";
import { useConsent } from "./consent-store";
import { setAssistant, setTranscription, startRecording, stopRecording, useRoomState } from "./room-state";

const ENCRYPTED = "Not available in encrypted meetings";

/**
 * Recording, transcription and the assistant, for the More menu and the command palette: what is on, who may
 * change it, and why something cannot be turned on. What the server does not offer is left out altogether.
 */
export function useCaptureControls() {
  const { code, encryptionKey } = useCallInfo();
  const { localParticipant } = useLocalParticipant();
  const role = useRole(localParticipant);
  const session = authClient.useSession();
  const config = useAppConfig().data;
  const state = useRoomState();
  const acknowledge = useConsent((consent) => consent.acknowledge);
  const encrypted = encryptionKey !== null;
  // Guests can be made co-host to keep a meeting running, but recording it needs an account.
  const canControl = isHostRole(role) && Boolean(session.data) && !isGuest(session.data);

  // Turning something off is always allowed, so a reason applies only while it is off.
  const blocked = (on: boolean) => (!on && encrypted ? ENCRYPTED : null);

  async function toggleRecording() {
    if (state.recording) {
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
    if (!state.transcription) {
      acknowledge({ transcription: true });
      useCaptions.getState().setVisible(true);
    }
    await setTranscription(code, !state.transcription);
  }

  async function toggleAssistant() {
    if (!state.assistant) {
      // The assistant reads the transcript, so turning it on turns that on too.
      acknowledge({ assistant: true, transcription: true });
      if (!state.transcription) {
        useCaptions.getState().setVisible(true);
      }
    }
    await setAssistant(code, !state.assistant);
  }

  return {
    ...state,
    encrypted,
    canControl,
    // Something still on can always be seen and turned off.
    transcriptionOffered: state.transcription || config?.transcription === true,
    assistantOffered: state.assistant || config?.assistant === true,
    recordingBlocked: blocked(state.recording),
    transcriptionBlocked: blocked(state.transcription),
    assistantBlocked: blocked(state.assistant),
    toggleRecording,
    toggleTranscription,
    toggleAssistant,
  };
}
