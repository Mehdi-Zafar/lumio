import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** What this server has been set up to offer. */
export type AppConfig = {
  googleSignIn: boolean;
  transcription: boolean;
  assistant: boolean;
  passwordReset: boolean;
  emailVerification: boolean;
  /** Set when the server can send push messages. */
  pushPublicKey: string | null;
  recordingRetentionDays: number;
};

export function useAppConfig() {
  return useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
}
