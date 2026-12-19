import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type AppConfig = { googleSignIn: boolean; transcription: boolean; assistant: boolean };

export function useAppConfig() {
  return useQuery({ queryKey: ["config"], queryFn: () => api<AppConfig>("/config"), staleTime: Infinity });
}
