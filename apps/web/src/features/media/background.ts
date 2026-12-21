import { BackgroundProcessor, supportsBackgroundProcessors, type BackgroundProcessorWrapper, type SwitchBackgroundProcessorOptions } from "@livekit/track-processors";
import type { LocalVideoTrack } from "livekit-client";

/** Scenes that ship with the app (public/backgrounds). */
export const SCENES = [
  { id: "loft", label: "Loft" },
  { id: "library", label: "Library" },
  { id: "dusk", label: "Dusk" },
  { id: "studio", label: "Studio" },
] as const;

export type Background = "none" | "blur" | "custom" | `scene:${(typeof SCENES)[number]["id"]}`;

export function isBackground(value: unknown): value is Background {
  return value === "none" || value === "blur" || value === "custom" || SCENES.some((scene) => value === `scene:${scene.id}`);
}

const CUSTOM_KEY = "lumio.background";
const BLUR_RADIUS = 12;
const WIDTH = 1280;
const HEIGHT = 720;

export const sceneUrl = (id: string) => `${import.meta.env.BASE_URL}backgrounds/${id}.svg`;

/** The person's own picture, kept in this browser only. */
export function customBackground(): string | null {
  try {
    return localStorage.getItem(CUSTOM_KEY);
  } catch {
    return null;
  }
}

/** Crops an uploaded picture to the video's shape, shrinks it and keeps it. */
export async function saveCustomBackground(file: File): Promise<void> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No canvas");
  }
  const scale = Math.max(WIDTH / image.width, HEIGHT / image.height);
  const [width, height] = [image.width * scale, image.height * scale];
  context.drawImage(image, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
  image.close();
  localStorage.setItem(CUSTOM_KEY, canvas.toDataURL("image/jpeg", 0.85));
}

let supported: boolean | undefined;

export function backgroundEffectsSupported(): boolean {
  // Asked on every render, and each check opens a WebGL context, which browsers allow only a few of.
  supported ??= supportsBackgroundProcessors();
  return supported;
}

/** The segmentation runtime and model are served by this app, so no frame or request goes elsewhere. */
const assetPaths = () => ({
  tasksVisionFileSet: `${import.meta.env.BASE_URL}vision/wasm`,
  modelAssetPath: `${import.meta.env.BASE_URL}vision/selfie_segmenter.tflite`,
});

function optionsFor(background: Background): SwitchBackgroundProcessorOptions | null {
  if (background === "none") {
    return null;
  }
  if (background === "blur") {
    return { mode: "background-blur", blurRadius: BLUR_RADIUS };
  }
  const imagePath = background === "custom" ? customBackground() : sceneUrl(background.slice("scene:".length));
  return imagePath ? { mode: "virtual-background", imagePath } : null;
}

const processors = new WeakMap<LocalVideoTrack, BackgroundProcessorWrapper>();
/** Changes to one track run one after another, so quick clicks cannot attach two processors. */
const pending = new WeakMap<LocalVideoTrack, Promise<void>>();

async function apply(track: LocalVideoTrack, background: Background): Promise<void> {
  const options = optionsFor(background);
  const existing = processors.get(track);
  if (!options) {
    if (existing) {
      processors.delete(track);
      await track.stopProcessor();
    }
    return;
  }
  if (existing) {
    await existing.switchTo(options);
    return;
  }
  const processor = BackgroundProcessor({ ...options, assetPaths: assetPaths() });
  await track.setProcessor(processor);
  processors.set(track, processor);
}

/** Puts a background behind a camera track. The processor travels with the track when it is published. */
export function setBackground(track: LocalVideoTrack, background: Background): Promise<void> {
  const next = (pending.get(track) ?? Promise.resolve()).catch(() => undefined).then(() => apply(track, background));
  pending.set(track, next);
  return next;
}
