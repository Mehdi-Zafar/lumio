import { useLocalParticipant } from "@livekit/components-react";
import { isHostRole, REACTION_EMOJI } from "@lumio/shared";
import { useEffect } from "react";
import { useCaptions } from "@/features/captions/caption-store";
import { useCommands, useCommandStore, type Command } from "@/features/commands/store";
import { useSaveMoment } from "@/features/outcomes/use-moments";
import { applyPreset, BUILT_IN_PRESETS } from "@/features/preferences/presets";
import { usePreferences } from "@/features/preferences/store";
import { useCaptureControls } from "@/features/recording/use-capture-controls";
import { useSideRooms } from "@/features/side-rooms/use-side-room";
import { announce } from "@/lib/announce";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";
import { useCallInfo, useCallRooms } from "./call-context";
import { useCallUi, type PanelTab } from "./call-store";
import { LAYOUTS } from "./layouts";
import { endMeetingForAll, inviteLink } from "./meeting-actions";
import { PANEL_LABELS } from "./SidePanel";
import type { useLocalControls } from "./use-local-controls";
import { useRole } from "./use-participant-state";
import { useSendReaction } from "./use-reactions";
import { useCameraFlip } from "./use-camera-flip";

/** Every in-call action, offered to the command palette while the call is on screen. */
export function useCallCommands(controls: ReturnType<typeof useLocalControls>): void {
  const { code, encryptionKey } = useCallInfo();
  const { main } = useCallRooms();
  const { localParticipant } = useLocalParticipant();
  const role = useRole(localParticipant);
  const capture = useCaptureControls();
  const saveMoment = useSaveMoment();
  const sendReaction = useSendReaction();
  const side = useSideRooms();
  const flip = useCameraFlip();
  const setInCall = useCommandStore((state) => state.setInCall);

  useEffect(() => {
    setInCall(true);
    return () => setInCall(false);
  }, [setInCall]);

  useCommands(() => {
    const ui = useCallUi.getState();
    const captions = useCaptions.getState();
    const { preferences } = usePreferences.getState();
    const call = (id: string, title: string, run: () => void, extra: Partial<Command> = {}): Command => ({
      id,
      title,
      group: "Call",
      run,
      ...extra,
    });

    const commands: Command[] = [
      call("mic", controls.isMicrophoneEnabled ? "Mute microphone" : "Unmute microphone", () => void controls.toggleMic(), {
        keywords: "audio voice",
      }),
      call("camera", controls.isCameraEnabled ? "Stop video" : "Start video", () => void controls.toggleCamera(), {
        keywords: "camera",
      }),
      call("share", controls.isScreenShareEnabled ? "Stop sharing your screen" : "Share your screen", () => void controls.toggleShare(), {
        keywords: "present",
        disabled: controls.canShare || controls.isScreenShareEnabled ? null : "Not available to you here",
      }),
      call("hand", controls.handRaised ? "Lower hand" : "Raise hand", () => void controls.toggleHand()),
      ...(flip ? [call("flip", "Switch camera (front or back)", () => void flip(), { keywords: "rear flip" })] : []),
      call("moment", "Save moment (last 30 seconds)", () => void saveMoment(), { keywords: "bookmark" }),
      ...(capture.assistantOffered
        ? [
            call("catch-up", "Catch me up", () => ui.setPanel("catchup"), {
              keywords: "summary missed assistant",
              disabled: capture.assistant ? null : "The assistant is off in this meeting",
            }),
          ]
        : []),
      ...REACTION_EMOJI.map((emoji) =>
        call(`react-${emoji}`, `React ${emoji}`, () => {
          void sendReaction(emoji, { identity: localParticipant.identity, name: localParticipant.name || "You" });
        }),
      ),
      ...(Object.keys(PANEL_LABELS) as PanelTab[])
        .filter((panel) => panel !== "catchup")
        .map((panel): Command => ({ id: `panel-${panel}`, title: `Open ${PANEL_LABELS[panel]}`, group: "Panels", run: () => ui.setPanel(panel) })),
      ...(ui.panel ? [{ id: "panel-close", title: "Close the side panel", group: "Panels", run: () => ui.setPanel(null) }] : []),
      { id: "board", title: ui.board ? "Close the whiteboard" : "Open the whiteboard", group: "Panels", keywords: "draw", run: ui.toggleBoard },
      ...LAYOUTS.map((layout): Command => ({
        id: `layout-${layout.value}`,
        title: `${layout.label} layout`,
        group: "Layout",
        keywords: "view",
        run: () => ui.setLayout(layout.value),
      })),
      ...[...BUILT_IN_PRESETS, ...preferences.presets].map((preset): Command => ({
        id: `preset-${preset.id}`,
        title: `Arrange for ${preset.name}`,
        group: "Layout",
        keywords: "preset",
        run: () => applyPreset(preset),
      })),
    ];

    if (capture.canControl) {
      commands.push(
        call("record", capture.recording ? "Stop recording" : "Start recording", () => void capture.toggleRecording(), {
          disabled: capture.recordingBlocked,
        }),
      );
      if (capture.transcriptionOffered) {
        commands.push(
          call("transcribe", capture.transcription ? "Stop transcription" : "Start transcription", () => void capture.toggleTranscription(), {
            disabled: capture.transcriptionBlocked,
            keywords: "captions",
          }),
        );
      }
      if (capture.assistantOffered) {
        commands.push(
          call("assistant", capture.assistant ? "Turn off the AI assistant" : "Turn on the AI assistant", () => void capture.toggleAssistant(), {
            disabled: capture.assistantBlocked,
          }),
        );
      }
    }
    if (capture.transcription) {
      commands.push(call("captions", captions.visible ? "Hide captions" : "Show captions", () => captions.setVisible(!captions.visible)));
    }
    commands.push(
      call("devices", "Audio and video settings", () => ui.setDialog("devices"), { keywords: "microphone camera speaker blur" }),
      call("doctor", "Connection doctor", () => ui.setDialog("doctor"), { keywords: "network problem lag quality" }),
      call("invite", "Copy invite link", () => {
        void platform()
          .copyText(inviteLink(code, encryptionKey))
          .then(() => {
            announce("Invite link copied");
            toast("Invite link copied", "success");
          });
      }),
    );
    if (isHostRole(role)) {
      commands.push(
        call("meeting-settings", "Meeting settings", () => ui.setDialog("meeting"), { keywords: "waiting room lock passcode" }),
        call("breakouts", "Breakout rooms", () => ui.setBreakoutsDialog(true)),
      );
    }
    if (side.active?.ref.kind === "breakout") {
      commands.push(call("return", "Return to the main room", () => void side.leave()));
    }
    commands.push(call("leave", "Leave the meeting", () => void main.disconnect(), { keywords: "hang up" }));
    if (role === "host") {
      commands.push(call("end", "End the meeting for everyone", () => void endMeetingForAll(code)));
    }
    return commands;
  });
}
