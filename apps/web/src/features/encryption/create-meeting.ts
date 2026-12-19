import { api } from "@/lib/api";
import { generateKey, keyCheck, keyFragment, rememberKey } from "./keys";

export async function createMeeting(): Promise<{ code: string; hash?: string }> {
  return api<{ code: string }>("/meetings", { method: "POST", body: {} });
}

/** Makes the key here, tells the server only its check value, and returns the fragment that carries it. */
export async function createEncryptedMeeting(): Promise<{ code: string; hash: string }> {
  const key = generateKey();
  const { code } = await api<{ code: string }>("/meetings", { method: "POST", body: { encryptionCheck: await keyCheck(key) } });
  rememberKey(code, key);
  return { code, hash: keyFragment(key) };
}
