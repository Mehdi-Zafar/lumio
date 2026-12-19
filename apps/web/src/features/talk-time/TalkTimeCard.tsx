import { Lock } from "lucide-react";
import { Switch } from "radix-ui";
import { useId } from "react";
import { usePreferences } from "@/features/preferences/store";
import { formatPosition } from "@/lib/format";
import { share } from "./logic";
import { useTalkTime } from "./use-talk-time";

/** How much you have spoken, shown to you alone. */
export function TalkTimeCard() {
  const mine = useTalkTime((state) => state.mine);
  const all = useTalkTime((state) => state.all);
  const nudge = usePreferences((state) => state.preferences.talkNudge);
  const update = usePreferences((state) => state.update);
  const id = useId();
  return (
    <section aria-label="Your talk time" className="flex flex-col gap-2 rounded-card border border-line p-3">
      <p className="flex items-center gap-1.5 text-12 text-muted">
        <Lock aria-hidden className="size-3.5" /> Only you see this
      </p>
      <p className="text-14" data-testid="talk-time">
        You have spoken for <span className="font-semibold">{formatPosition(mine)}</span>
        {all > 0 ? `, ${share({ mine, all })}% of the talking` : ""}.
      </p>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-13 text-muted">
          Tell me if I am doing most of it
        </label>
        <Switch.Root
          id={id}
          checked={nudge}
          onCheckedChange={(talkNudge) => update({ talkNudge })}
          className="relative h-6 w-11 shrink-0 rounded-full bg-line data-[state=checked]:bg-accent"
        >
          <Switch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-surface transition-transform transition-lumio data-[state=checked]:translate-x-[22px]" />
        </Switch.Root>
      </div>
    </section>
  );
}
