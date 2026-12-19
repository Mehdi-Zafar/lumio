/**
 * Keys for end-to-end encrypted meetings. A key is made in the host's browser and travels only in the part of
 * the invite link after "#", which browsers never send to a server.
 */

const STORAGE_PREFIX = "lumio.e2ee.";
const KEY_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function generateKey(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** What the server is told: enough to notice a wrong key, useless for finding the right one. */
export async function keyCheck(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lumio-e2ee-check:v1:${key}`));
  return base64Url(new Uint8Array(digest));
}

/** The key in a pasted link, a "#key=…" fragment, or typed on its own. */
export function keyFrom(input: string): string | null {
  const text = input.trim();
  const fromLink = /[#&]key=([A-Za-z0-9_-]+)/.exec(text)?.[1];
  const key = fromLink ?? text;
  return KEY_PATTERN.test(key) ? key : null;
}

export const keyFragment = (key: string) => `key=${key}`;

export function rememberKey(code: string, key: string): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + code, key);
  } catch {
    // Private mode: the link still carries the key.
  }
}

/** The key for this meeting from the address bar, or from an earlier visit on this device. */
export function knownKey(code: string, hash: string = window.location.hash): string | null {
  const fromHash = hash ? keyFrom(hash.startsWith("#") ? hash : `#${hash}`) : null;
  if (fromHash) {
    return fromHash;
  }
  try {
    return localStorage.getItem(STORAGE_PREFIX + code);
  } catch {
    return null;
  }
}
