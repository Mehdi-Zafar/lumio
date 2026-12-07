import { Avatar, Button, Chip, Pill, SelectField, Tabs, TabsList, TabsTrigger, TextField } from "@lumio/ui";
import { createFileRoute } from "@tanstack/react-router";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";

export const Route = createFileRoute("/styleguide")({
  component: Styleguide,
});

const colorTokens = [
  "bg",
  "surface",
  "raised",
  "line",
  "text",
  "muted",
  "accent",
  "accent-text",
  "on-accent",
  "teal",
  "danger",
  "tile-1",
  "tile-2",
  "tile-3",
  "tile-4",
] as const;

const sizes = [
  { px: 12, className: "text-12" },
  { px: 13, className: "text-13" },
  { px: 14, className: "text-14" },
  { px: 16, className: "text-16" },
  { px: 18, className: "text-18 font-display font-semibold" },
  { px: 22, className: "text-22 font-display font-semibold" },
  { px: 40, className: "text-40 font-display font-semibold" },
] as const;

const radii = [
  { name: "control", className: "rounded-control" },
  { name: "card", className: "rounded-card" },
  { name: "tile", className: "rounded-tile" },
  { name: "dock", className: "rounded-dock" },
] as const;

/** Living reference for the design tokens, used to check both themes against DESIGN.md. */
function Styleguide() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-10 pad-screen py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-display text-22 text-accent-text">Lumio</p>
          <h1 className="text-40">Design tokens</h1>
        </div>
        <ThemeSwitcher />
      </header>

      <section aria-labelledby="colors" className="flex flex-col gap-4">
        <h2 id="colors" className="text-18">
          Color
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {colorTokens.map((token) => (
            <li key={token} className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
              <span
                data-token={token}
                className="h-14 rounded-control border border-line"
                style={{ background: `var(--${token})` }}
              />
              <code className="text-12 text-muted">--{token}</code>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="type" className="flex flex-col gap-3">
        <h2 id="type" className="text-18">
          Type
        </h2>
        {sizes.map((size) => (
          <p key={size.px} className={size.className}>
            {size.px}px · Light on the speaker
          </p>
        ))}
      </section>

      <section aria-labelledby="controls" className="flex flex-col gap-4">
        <h2 id="controls" className="text-18">
          Controls
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button>Mute</Button>
          <Button pressed>Raise hand</Button>
          <Button variant="accent">Save moment</Button>
          <Button variant="danger">Leave</Button>
          <Button variant="ghost">Edit</Button>
          <Button variant="outline">Outline</Button>
          <Button disabled>Disabled</Button>
          <Button loading>Saving</Button>
        </div>
        <Tabs defaultValue="outcomes">
          <TabsList aria-label="Panels">
            <TabsTrigger value="outcomes">Outcomes</TabsTrigger>
            <TabsTrigger value="chat">Chat</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
            <TabsTrigger value="people">People</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="grid max-w-md gap-4">
          <TextField label="Display name" placeholder="Your name" />
          <TextField label="Passcode" error="That passcode is not right." />
          <SelectField
            label="Microphone"
            options={[
              { value: "a", label: "Built-in microphone" },
              { value: "b", label: "USB headset" },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Pill>
            2 of 4 · Launch plan <span className="text-muted">3:48 left</span>
          </Pill>
          <Chip>Sara Ahmed · speaking</Chip>
          <Avatar name="Sara Ahmed" size="lg" />
        </div>
      </section>

      <section aria-labelledby="shape" className="flex flex-col gap-4">
        <h2 id="shape" className="text-18">
          Shape
        </h2>
        <div className="flex flex-wrap gap-3">
          {radii.map((radius) => (
            <div
              key={radius.name}
              className={`grid h-20 w-32 place-items-center border border-line bg-raised text-13 ${radius.className}`}
            >
              {radius.name}
            </div>
          ))}
          <div className="speaker-glow grid h-20 w-40 place-items-center rounded-tile bg-tile-1 text-13">
            speaker glow
          </div>
        </div>
      </section>
    </main>
  );
}
