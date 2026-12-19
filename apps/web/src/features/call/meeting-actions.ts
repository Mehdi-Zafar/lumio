import { keyFragment } from "@/features/encryption/keys";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platform } from "@/platform";

/** The link that lets someone else join. For an encrypted meeting it carries the key, after "#". */
export const inviteLink = (code: string, encryptionKey: string | null) =>
  platform().meetingLink(code, encryptionKey ? keyFragment(encryptionKey) : undefined);

export async function endMeetingForAll(code: string): Promise<void> {
  try {
    await api(`/meetings/${code}/end`, { method: "POST" });
  } catch (error) {
    toast(error instanceof ApiError ? error.message : "Could not end the meeting.", "warning");
  }
}
