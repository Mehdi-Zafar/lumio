import { useEffect, useRef } from "react";
import { announce } from "@/lib/announce";
import { useCallUi } from "./call-store";
import type { useLocalControls } from "./use-local-controls";

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isElsewhere(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest(".excalidraw, [role=dialog], [role=menu], [role=listbox]") !== null;
}

function isActivatable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.tagName === "BUTTON" || target.getAttribute("role") === "menuitem");
}

/**
 * Keyboard shortcuts: Ctrl/Cmd+D mic, Ctrl/Cmd+E camera, M to save a moment, and push-to-talk (hold Space
 * while muted) when it is turned on.
 */
export function useCallShortcuts(controls: ReturnType<typeof useLocalControls>, saveMoment: () => Promise<void>): void {
  const pushToTalk = useCallUi((state) => state.pushToTalk);
  const talking = useRef(false);
  const latest = useRef(controls);
  latest.current = controls;
  const moment = useRef(saveMoment);
  moment.current = saveMoment;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target)) {
        return;
      }
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "d") {
        event.preventDefault();
        void latest.current.toggleMic();
        return;
      }
      if (modifier && event.key.toLowerCase() === "e") {
        event.preventDefault();
        void latest.current.toggleCamera();
        return;
      }
      // The whiteboard and open dialogs or menus have their own use for single letters.
      if (event.key.toLowerCase() === "m" && !modifier && !event.altKey && !event.repeat && !isElsewhere(event.target)) {
        event.preventDefault();
        void moment.current();
        return;
      }
      if (pushToTalk && event.code === "Space" && !event.repeat && !isActivatable(event.target)) {
        if (!latest.current.isMicrophoneEnabled && latest.current.canUnmute) {
          event.preventDefault();
          talking.current = true;
          void latest.current.setMic(true);
          announce("Talking");
        }
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" && talking.current) {
        event.preventDefault();
        talking.current = false;
        void latest.current.setMic(false);
      }
    };
    const onBlur = () => {
      if (talking.current) {
        talking.current = false;
        void latest.current.setMic(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [pushToTalk]);
}
