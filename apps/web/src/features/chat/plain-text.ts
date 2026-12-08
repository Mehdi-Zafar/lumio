import { MENTION_PATTERN, type Message } from "@lumio/shared";

/** A message body as plain text, with mentions as "@Name" (for previews, notifications and toasts). */
export function plainText(message: Pick<Message, "body" | "mentions">, max = 140, options: { keepCode?: boolean } = {}): string {
  const names = new Map(message.mentions.map((mention) => [mention.id, mention.name]));
  const text = message.body
    .replace(MENTION_PATTERN, (_match, id: string) => `@${names.get(id) ?? "someone"}`)
    // Search results keep code (the match may be inside it); short previews shorten it.
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, (_match, code: string) => (options.keepCode ? ` ${code} ` : "[code]"))
    .replace(/[*_~`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Rewrites "<@id>" tokens as "@Name" for editing, and returns the names used so they can be turned back. */
export function bodyForEditing(message: Pick<Message, "body" | "mentions">): { text: string; mentions: Map<string, string> } {
  const names = new Map(message.mentions.map((mention) => [mention.id, mention.name]));
  const mentions = new Map<string, string>();
  const text = message.body.replace(MENTION_PATTERN, (_match, id: string) => {
    const name = names.get(id) ?? "someone";
    mentions.set(name, id);
    return `@${name}`;
  });
  return { text, mentions };
}

/** Turns "@Name" back into "<@id>" for the names picked from the mention list (longest names first). */
export function encodeMentions(text: string, mentions: ReadonlyMap<string, string>): string {
  let result = text;
  const names = [...mentions.keys()].sort((a, b) => b.length - a.length);
  for (const name of names) {
    const id = mentions.get(name);
    if (!id) {
      continue;
    }
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp(`@${escaped}(?![\\p{L}\\p{N}])`, "gu"), `<@${id}>`);
  }
  return result;
}
