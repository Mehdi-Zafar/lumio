import type { ThemeMode } from "@lumio/ui";
import { cn } from "@lumio/ui";
import { Monitor, Moon, Sun } from "lucide-react";
import { useThemeStore } from "@/lib/theme-store";

const options: Array<{ mode: ThemeMode; label: string; Icon: typeof Sun }> = [
  { mode: "system", label: "System", Icon: Monitor },
  { mode: "light", label: "Light", Icon: Sun },
  { mode: "dark", label: "Dark", Icon: Moon },
];

export function ThemeSwitcher({ className }: { className?: string }) {
  const mode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("inline-flex gap-1 rounded-control bg-raised p-1", className)}>
      {options.map(({ mode: option, label, Icon }) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={mode === option}
          onClick={() => setMode(option)}
          className={cn(
            "inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3 text-13 font-medium transition-colors transition-lumio",
            mode === option ? "bg-surface text-text shadow-float" : "text-muted hover:text-text",
          )}
        >
          <Icon aria-hidden="true" className="size-4" />
          {label}
        </button>
      ))}
    </div>
  );
}
