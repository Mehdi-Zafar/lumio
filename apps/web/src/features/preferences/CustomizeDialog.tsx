import { completeDockOrder, MAX_PRESETS, type DockItem, type Preferences } from "@lumio/shared";
import { ACCENT_PRESETS, Button, checkAccent, cn, Dialog, DialogClose, TextField } from "@lumio/ui";
import { ArrowDown, ArrowUp, Check, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { useCommandStore } from "@/features/commands/store";
import { useAppConfig } from "@/lib/use-app-config";
import { applyPreset, BUILT_IN_PRESETS, currentPreset } from "./presets";
import { usePreferences } from "./store";

const DOCK_LABELS: Record<DockItem, string> = {
  mic: "Microphone",
  camera: "Camera",
  share: "Share screen",
  react: "React",
  hand: "Raise hand",
  moment: "Save moment",
  catchup: "Catch me up",
};

/** Appearance, dock, panels and saved arrangements. Every change applies at once. */
export function CustomizeDialog() {
  const open = usePreferences((state) => state.customizing);
  const setOpen = usePreferences((state) => state.setCustomizing);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Customize Lumio" description="Changes apply as you make them." className="sm:w-[min(600px,calc(100vw-40px))]">
      {open ? <Options /> : null}
      <DialogClose asChild>
        <Button variant="accent" className="self-end">
          Done
        </Button>
      </DialogClose>
    </Dialog>
  );
}

function Options() {
  const preferences = usePreferences((state) => state.preferences);
  const update = usePreferences((state) => state.update);
  const inCall = useCommandStore((state) => state.inCall);
  const { appearance, panel } = preferences;
  const look = (change: Partial<Preferences["appearance"]>) => update({ appearance: { ...preferences.appearance, ...change } });
  const arrange = (change: Partial<Preferences["panel"]>) => update({ panel: { ...preferences.panel, ...change } });

  return (
    <div className="flex flex-col gap-5">
      {inCall ? <Presets /> : null}

      <Group title="Theme">
        <ThemeSwitcher />
      </Group>
      <Accent value={appearance.accent} onChange={(accent) => look({ accent })} />
      <Choice
        title="Density"
        value={appearance.density}
        onChange={(density) => look({ density })}
        options={[
          ["compact", "Compact"],
          ["comfortable", "Comfortable"],
          ["spacious", "Spacious"],
        ]}
        hint="Touch screens keep full-size controls."
      />
      <Choice
        title="Corners"
        value={appearance.corners}
        onChange={(corners) => look({ corners })}
        options={[
          ["sharp", "Sharp"],
          ["default", "Soft"],
          ["round", "Round"],
        ]}
      />
      <Choice
        title="Tile shape"
        value={appearance.tile}
        onChange={(tile) => look({ tile })}
        options={[
          ["wide", "Wide 16:9"],
          ["classic", "Classic 4:3"],
          ["square", "Square"],
        ]}
      />
      <Choice
        title="Background"
        value={appearance.ambience}
        onChange={(ambience) => look({ ambience })}
        options={[
          ["none", "Plain"],
          ["glow", "Warm glow"],
          ["dusk", "Dusk"],
        ]}
      />
      <Choice
        title="Dock position"
        value={appearance.dock}
        onChange={(dock) => look({ dock })}
        options={[
          ["bottom", "Bottom"],
          ["top", "Top"],
          ["left", "Left"],
          ["right", "Right"],
        ]}
        hint="Phones keep the dock at the bottom."
      />
      <DockOrder order={preferences.dockOrder} onChange={(dockOrder) => update({ dockOrder })} />
      <Choice
        title="Side panel"
        value={panel.side}
        onChange={(side) => arrange({ side })}
        options={[
          ["right", "On the right"],
          ["left", "On the left"],
        ]}
      />
      <Choice
        title="Captions"
        value={panel.captions}
        onChange={(captions) => arrange({ captions })}
        options={[
          ["over", "Over the video"],
          ["below", "Below the video"],
          ["float", "Floating (drag it)"],
        ]}
      />
      <Choice
        title="Talk-time reminder"
        value={preferences.talkNudge ? "on" : "off"}
        onChange={(value) => update({ talkNudge: value === "on" })}
        options={[
          ["on", "On"],
          ["off", "Off"],
        ]}
        hint="A private note when you have been doing most of the talking."
      />
    </div>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-13 font-semibold text-muted">{title}</h3>
      {children}
      {hint ? <p className="text-12 text-muted">{hint}</p> : null}
    </section>
  );
}

const pill =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-3 text-13 font-medium transition-colors transition-lumio " +
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent";

function Choice<T extends string>({
  title,
  value,
  options,
  onChange,
  hint,
}: {
  title: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
  hint?: string;
}) {
  const name = useId();
  return (
    <Group title={title} {...(hint ? { hint } : {})}>
      <div role="radiogroup" aria-label={title} className="flex flex-wrap gap-1.5">
        {options.map(([option, label]) => (
          <label key={option} className={cn(pill, value === option ? "bg-accent text-on-accent" : "bg-raised hover:bg-raised-hover")}>
            <input type="radio" className="sr-only" name={name} checked={value === option} onChange={() => onChange(option)} />
            {label}
          </label>
        ))}
      </div>
    </Group>
  );
}

function Accent({ value, onChange }: { value: string | null; onChange: (accent: string | null) => void }) {
  const [rejected, setRejected] = useState(false);
  const preset = ACCENT_PRESETS.some((option) => option.value === value);
  const amber = ACCENT_PRESETS[0]?.swatch ?? "";

  function pick(accent: string) {
    // Text on the accent has to stay readable.
    const readable = checkAccent(accent).ok;
    setRejected(!readable);
    if (readable) {
      onChange(accent);
    }
  }

  return (
    <Group title="Accent color">
      <div className="flex flex-wrap items-center gap-2">
        {ACCENT_PRESETS.map((option) => (
          <button
            key={option.name}
            type="button"
            aria-label={option.name}
            aria-pressed={value === option.value}
            title={option.name}
            onClick={() => {
              setRejected(false);
              onChange(option.value);
            }}
            className="grid size-11 place-items-center rounded-full border border-line"
            style={{ background: option.swatch }}
          >
            {value === option.value ? <Check aria-hidden className="size-5 text-on-accent" /> : null}
          </button>
        ))}
        <label className={cn(pill, "bg-raised hover:bg-raised-hover")}>
          <input type="color" value={value ?? amber} onChange={(event) => pick(event.target.value)} className="size-7 cursor-pointer border-0 bg-transparent p-0" />
          {preset ? "Custom" : "Custom (in use)"}
        </label>
      </div>
      {rejected ? (
        <p role="alert" className="text-13 text-danger">
          Text would be hard to read on that color. Pick a lighter or darker one.
        </p>
      ) : null}
    </Group>
  );
}

function DockOrder({ order, onChange }: { order: DockItem[]; onChange: (order: DockItem[]) => void }) {
  const assistant = useAppConfig().data?.assistant === true;
  const all = completeDockOrder(order);
  const listed = all.filter((item) => item !== "catchup" || assistant);
  /** Swaps a button with its neighbour in the list; one that is not listed keeps its place. */
  function move(index: number, by: -1 | 1) {
    const item = listed[index];
    const other = listed[index + by];
    if (item && other) {
      onChange(all.map((entry) => (entry === item ? other : entry === other ? item : entry)));
    }
  }
  return (
    <Group title="Dock buttons" hint="More and Leave always come last. Buttons that do not apply to a meeting are left out.">
      <ol aria-label="Dock buttons in order" className="flex flex-col gap-1">
        {listed.map((item, index) => (
          <li key={item} data-item={item} className="flex min-h-11 items-center gap-2 rounded-control bg-raised pl-3">
            <span className="flex-1 text-14">{DOCK_LABELS[item]}</span>
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11"
              aria-label={`Move ${DOCK_LABELS[item]} earlier`}
              icon={<ArrowUp aria-hidden className="size-4" />}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            />
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11"
              aria-label={`Move ${DOCK_LABELS[item]} later`}
              icon={<ArrowDown aria-hidden className="size-4" />}
              disabled={index === listed.length - 1}
              onClick={() => move(index, 1)}
            />
          </li>
        ))}
      </ol>
    </Group>
  );
}

function Presets() {
  const saved = usePreferences((state) => state.preferences.presets);
  const update = usePreferences((state) => state.update);
  const [name, setName] = useState("");

  function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || saved.length >= MAX_PRESETS) {
      return;
    }
    update({ presets: [...saved, currentPreset(name.trim())] });
    setName("");
  }

  return (
    <Group title="Arrangements" hint="An arrangement keeps the layout, the side panel, the dock position and captions.">
      <div className="flex flex-wrap gap-1.5">
        {BUILT_IN_PRESETS.map((preset) => (
          <Button key={preset.id} onClick={() => applyPreset(preset)}>
            {preset.name}
          </Button>
        ))}
        {saved.map((preset) => (
          <span key={preset.id} className="inline-flex">
            <Button className="rounded-r-none" onClick={() => applyPreset(preset)}>
              {preset.name}
            </Button>
            <Button
              className="rounded-l-none px-2"
              aria-label={`Delete ${preset.name}`}
              icon={<Trash2 aria-hidden className="size-4" />}
              onClick={() => update({ presets: saved.filter((other) => other.id !== preset.id) })}
            />
          </span>
        ))}
      </div>
      {saved.length < MAX_PRESETS ? (
        <form onSubmit={save} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <TextField label="Save what is on screen as" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="off" />
          </div>
          <Button type="submit" disabled={!name.trim()}>
            Save
          </Button>
        </form>
      ) : null}
    </Group>
  );
}
