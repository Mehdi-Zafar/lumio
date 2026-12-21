import { cn } from "@lumio/ui";
import { useNavigate } from "@tanstack/react-router";
import { Dialog } from "radix-ui";
import { useEffect, useId, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createEncryptedMeeting, createMeeting } from "@/features/encryption/create-meeting";
import { usePreferences } from "@/features/preferences/store";
import { authClient, isGuest } from "@/lib/auth-client";
import { useThemeStore } from "@/lib/theme-store";
import { toast } from "@/lib/toast";
import { searchCommands, useCommands, useCommandStore, type Command } from "./store";
import { signOut } from "@/lib/sign-out";

/** Actions available everywhere in the app. Screens add their own while they are mounted. */
function useAppCommands(): void {
  const navigate = useNavigate();
  const session = authClient.useSession();
  const account = Boolean(session.data) && !isGuest(session.data);
  const inCall = useCommandStore((state) => state.inCall);
  const setMode = useThemeStore((state) => state.setMode);
  const customize = usePreferences((state) => state.setCustomizing);

  async function start(create: () => Promise<{ code: string; hash?: string }>) {
    try {
      const { code, hash } = await create();
      await navigate({ to: "/m/$code", params: { code }, ...(hash ? { hash } : {}) });
    } catch {
      toast("The meeting could not be created. Please try again.", "warning");
    }
  }

  useCommands(() => {
    const appearance: Command[] = [
      { id: "customize", title: "Customize appearance and dock", group: "Appearance", keywords: "accent density corners tiles settings", run: () => customize(true) },
      { id: "theme-system", title: "Use the system theme", group: "Appearance", run: () => setMode("system") },
      { id: "theme-light", title: "Use the light theme", group: "Appearance", run: () => setMode("light") },
      { id: "theme-dark", title: "Use the dark theme", group: "Appearance", run: () => setMode("dark") },
    ];
    // Going elsewhere during a call would drop it; leaving has its own command there.
    if (inCall) {
      return appearance;
    }
    const places: Command[] = [{ id: "home", title: "Go home", group: "Go to", run: () => void navigate({ to: "/" }) }];
    if (account) {
      places.push(
        { id: "new-meeting", title: "Start a new meeting", group: "Meetings", run: () => void start(createMeeting) },
        {
          id: "new-encrypted",
          title: "Start an end-to-end encrypted meeting",
          group: "Meetings",
          keywords: "private e2ee secure",
          run: () => void start(createEncryptedMeeting),
        },
        { id: "chat", title: "Open chat", group: "Go to", keywords: "messages channels", run: () => void navigate({ to: "/chat" }) },
        { id: "contacts", title: "Open contacts", group: "Go to", keywords: "people call", run: () => void navigate({ to: "/chat/contacts" }) },
        { id: "search", title: "Search messages", group: "Go to", run: () => void navigate({ to: "/chat/search", search: { q: "" } }) },
        { id: "sign-out", title: "Sign out", group: "Account", run: () => void signOut().then(() => session.refetch()) },
      );
    } else {
      places.push({ id: "sign-in", title: "Sign in", group: "Account", run: () => void navigate({ to: "/sign-in" }) });
    }
    return [...places, ...appearance];
  });
}

/** Ctrl or Cmd+K: search and run any action. */
export function CommandPalette() {
  const open = useCommandStore((state) => state.open);
  const setOpen = useCommandStore((state) => state.setOpen);
  useAppCommands();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "k") {
        // The whiteboard uses the same keys for links.
        if (event.target instanceof HTMLElement && event.target.closest(".excalidraw")) {
          return;
        }
        event.preventDefault();
        setOpen(!useCommandStore.getState().open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="lumio-fade fixed inset-0 z-50 bg-scrim" />
        <Dialog.Content className="lumio-pop fixed inset-x-3 top-[10dvh] z-50 mx-auto flex max-h-[70dvh] max-w-xl flex-col overflow-hidden rounded-panel border border-line bg-surface text-text shadow-float">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Type to search, then press Enter to run.</Dialog.Description>
          {open ? <Palette /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Palette() {
  const sources = useCommandStore((state) => state.sources);
  const setOpen = useCommandStore((state) => state.setOpen);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  // Read once per opening; screens added later come first, so what is in front of you is on top.
  const all = useMemo(() => [...sources].reverse().flatMap((source) => source()), [sources]);
  const shown = searchCommands(all, query);
  const current = shown[Math.min(active, shown.length - 1)];

  useEffect(() => {
    document.getElementById(`${listId}-${current?.id}`)?.scrollIntoView({ block: "nearest" });
  }, [current?.id, listId]);

  function run(command: Command) {
    if (command.disabled) {
      return;
    }
    setOpen(false);
    // After the palette has closed and handed focus back.
    window.setTimeout(command.run, 0);
  }

  function onKeyDown(event: ReactKeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((Math.min(active, shown.length - 1) + step + shown.length) % Math.max(1, shown.length));
    } else if (event.key === "Enter" && current) {
      event.preventDefault();
      run(current);
    }
  }

  return (
    <>
      <input
        autoFocus
        role="combobox"
        aria-label="Search commands"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={current ? `${listId}-${current.id}` : undefined}
        value={query}
        placeholder="Type a command"
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        className="min-h-14 w-full shrink-0 border-b border-line bg-transparent px-5 text-16 text-text outline-none placeholder:text-muted"
      />
      <ul id={listId} role="listbox" aria-label="Commands" className="min-h-0 flex-1 overflow-y-auto p-2">
        {shown.map((command, index) => (
          <li
            key={command.id}
            id={`${listId}-${command.id}`}
            role="option"
            aria-selected={command === current}
            aria-disabled={command.disabled ? true : undefined}
            onMouseMove={() => setActive(index)}
            onClick={() => run(command)}
            className={cn(
              "flex min-h-11 cursor-default items-center justify-between gap-3 rounded-control px-3 text-14",
              command === current && "bg-raised",
              command.disabled && "text-muted",
            )}
          >
            <span className="min-w-0">
              <span className="block truncate">{command.title}</span>
              {command.disabled ? <span className="block text-12">{command.disabled}</span> : null}
            </span>
            <span className="shrink-0 text-12 text-muted">{command.group}</span>
          </li>
        ))}
        {shown.length === 0 ? (
          <li role="option" aria-selected="false" aria-disabled="true" className="px-3 py-4 text-14 text-muted">
            Nothing matches “{query}”.
          </li>
        ) : null}
      </ul>
    </>
  );
}
