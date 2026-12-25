import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/** Values an installer is built with (see build.ts). Both are optional: an unset one just turns the feature off. */
const AppConfig = z.object({
  serverUrl: z.string().nullable().catch(null),
  updateUrl: z.string().nullable().catch(null),
});
export type AppConfig = z.infer<typeof AppConfig>;

export function loadAppConfig(directory: string): AppConfig {
  try {
    return AppConfig.parse(JSON.parse(readFileSync(join(directory, "app-config.json"), "utf8")));
  } catch {
    return { serverUrl: null, updateUrl: null };
  }
}
