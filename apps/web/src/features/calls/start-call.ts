import type { StartCallResponse } from "@lumio/shared";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/lib/toast";

/** Rings the other people in a DM or channel and takes the caller straight into the call. */
export function useStartCall() {
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (conversationId: string) => api<StartCallResponse>("/calls", { method: "POST", body: { conversationId } }),
    onSuccess: ({ call, joinExisting }) => {
      void navigate({
        to: "/m/$code",
        params: { code: call.meetingCode },
        search: joinExisting ? { autojoin: true } : { autojoin: true, call: call.id },
      });
    },
    onError: (error) => toast(error instanceof ApiError ? error.message : "The call could not start.", "warning"),
  });
}
