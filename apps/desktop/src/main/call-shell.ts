import { EventEmitter } from "node:events";
import type { CallShellState } from "@lumio/shared";

/** What the app window last told the shell about the call; the tray and the mini window follow it. */
export class CallShell extends EventEmitter<{ change: [CallShellState | null] }> {
  private current: CallShellState | null = null;

  get state(): CallShellState | null {
    return this.current;
  }

  set(state: CallShellState | null): void {
    this.current = state;
    this.emit("change", state);
  }
}
