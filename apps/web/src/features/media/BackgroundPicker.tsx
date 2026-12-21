import { cn } from "@lumio/ui";
import { Ban, ImagePlus, Sparkles } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { toast } from "@/lib/toast";
import { customBackground, saveCustomBackground, SCENES, sceneUrl, type Background } from "./background";

type Props = { value: Background; onChange: (value: Background) => void; disabled?: boolean };

/** No effect, blur, one of the built-in scenes, or a picture of your own. */
export function BackgroundPicker({ value, onChange, disabled = false }: Props) {
  const inputId = useId();
  const [custom, setCustom] = useState(customBackground);

  async function upload(file: File | undefined) {
    if (!file) {
      return;
    }
    try {
      await saveCustomBackground(file);
      setCustom(customBackground());
      onChange("custom");
    } catch {
      toast("That picture could not be used. Try a JPEG or PNG.", "warning");
    }
  }

  const option = (choice: Background, label: string, content: ReactNode) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === choice}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => onChange(choice)}
      className={cn(
        "grid aspect-video min-h-11 place-items-center overflow-hidden rounded-control border-2 bg-raised disabled:opacity-50",
        value === choice ? "border-accent" : "border-transparent hover:border-line",
      )}
    >
      {content}
    </button>
  );

  const picture = (source: string) => <img src={source} alt="" className="size-full object-cover" />;

  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Background" className="grid grid-cols-3 gap-2">
        {option("none", "No effect", <Ban aria-hidden className="size-5 text-muted" />)}
        {option("blur", "Blur background", <Sparkles aria-hidden className="size-5" />)}
        {SCENES.map((scene) => (
          <span key={scene.id} className="contents">
            {option(`scene:${scene.id}`, scene.label, picture(sceneUrl(scene.id)))}
          </span>
        ))}
        {custom ? option("custom", "Your picture", picture(custom)) : null}
      </div>
      <label
        htmlFor={inputId}
        className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control text-13 font-medium text-muted hover:bg-raised hover:text-text"
      >
        <ImagePlus aria-hidden className="size-4" />
        {custom ? "Use a different picture" : "Use your own picture"}
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          void upload(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}
