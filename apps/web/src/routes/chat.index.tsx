import { createFileRoute } from "@tanstack/react-router";
import { MessagesSquare } from "lucide-react";

export const Route = createFileRoute("/chat/")({
  component: ChatHome,
});

function ChatHome() {
  return (
    <div className="hidden flex-1 place-items-center p-8 text-center md:grid">
      <div className="flex max-w-sm flex-col items-center gap-3">
        <MessagesSquare aria-hidden className="size-10 text-accent-text" />
        <h1 className="text-22">Pick a conversation</h1>
        <p className="text-muted">Open a channel or a direct message, or start one from the sidebar. Meeting chats stay here after each call.</p>
      </div>
    </div>
  );
}
