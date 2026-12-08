import type { SearchResult } from "@lumio/shared";
import { Spinner } from "@lumio/ui";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Hash, MessageSquare, Video } from "lucide-react";
import type { ReactNode } from "react";
import { plainText } from "@/features/chat/plain-text";
import { api } from "@/lib/api";

export const Route = createFileRoute("/chat/search")({
  validateSearch: (search: Record<string, unknown>): { q: string } => ({ q: typeof search.q === "string" ? search.q : "" }),
  component: SearchPage,
});

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Wraps the matching word prefixes in <mark>. */
function highlight(text: string, terms: readonly string[]): ReactNode[] {
  if (terms.length === 0) {
    return [text];
  }
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`((?<![\\p{L}\\p{N}])(?:${escaped.join("|")})[\\p{L}\\p{N}]*)`, "giu");
  return text.split(pattern).map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="rounded-[4px] bg-accent px-0.5 text-on-accent">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function SearchPage() {
  const { q } = Route.useSearch();
  const results = useQuery({
    queryKey: ["search", q],
    queryFn: async () => (await api<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}`)).results,
    enabled: q.trim().length > 0,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-16 items-center gap-3 border-b border-line px-4">
        <Link to="/chat" aria-label="Back to conversations" className="grid size-11 place-items-center rounded-control text-muted hover:bg-raised md:hidden">
          <ArrowLeft aria-hidden className="size-5" />
        </Link>
        <h1 className="truncate font-display text-18 font-semibold">Results for “{q}”</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {results.isPending && q ? (
          <div role="status" className="flex justify-center py-8 text-muted">
            <Spinner label="Searching" />
          </div>
        ) : null}
        {results.isError ? <p role="alert" className="p-4 text-14 text-muted">{results.error.message}</p> : null}
        {results.data?.length === 0 ? (
          <p className="p-6 text-center text-14 text-muted">No messages match “{q}”. Try fewer or different words.</p>
        ) : null}
        <ul className="flex flex-col gap-2" aria-label="Search results">
          {results.data?.map((result) => {
            const Icon = result.conversation.kind === "channel" ? Hash : result.conversation.kind === "meeting" ? Video : MessageSquare;
            const inThread = result.message.parentId;
            return (
              <li key={result.message.id}>
                <Link
                  to="/chat/$conversationId"
                  params={{ conversationId: result.conversation.id }}
                  search={inThread ? { thread: inThread } : { m: result.message.id }}
                  data-testid="search-result"
                  className="flex flex-col gap-1 rounded-card border border-line bg-surface p-3 hover:border-muted"
                >
                  <span className="flex items-center gap-2 text-12 text-muted">
                    <Icon aria-hidden className="size-3.5" />
                    {result.conversation.title}
                    {inThread ? " · in a thread" : ""} · {when.format(new Date(result.message.createdAt))}
                  </span>
                  <span className="text-14 font-semibold">{result.message.author.name}</span>
                  <span className="text-14">{highlight(plainText(result.message, 300, { keepCode: true }), result.terms)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
