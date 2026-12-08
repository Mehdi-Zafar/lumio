import { MENTION_PATTERN, type Message } from "@lumio/shared";
import { cn } from "@lumio/ui";
import { memo, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const MENTION_SCHEME = "mention:";

/** `<@id>` becomes a markdown link with a private scheme, rendered as a mention chip below. */
function withMentionLinks(body: string, names: Map<string, string>): string {
  return body.replace(MENTION_PATTERN, (_match, id: string) => {
    const name = (names.get(id) ?? "someone").replace(/[[\]\\]/g, "");
    return `[@${name}](${MENTION_SCHEME}${id})`;
  });
}

function urlTransform(url: string): string {
  return url.startsWith(MENTION_SCHEME) ? url : defaultUrlTransform(url);
}

function components(me: string | null): Components {
  return {
    a: ({ href, children }) => {
      if (href?.startsWith(MENTION_SCHEME)) {
        const isMe = href.slice(MENTION_SCHEME.length) === me;
        return (
          <span
            data-testid="mention"
            className={cn("rounded-[6px] px-1 font-semibold", isMe ? "bg-accent text-on-accent" : "bg-raised text-accent-text")}
          >
            {children}
          </span>
        );
      }
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-text underline underline-offset-2">
          {children}
        </a>
      );
    },
    p: ({ children }) => <p className="whitespace-pre-wrap break-words [&:not(:first-child)]:mt-1.5">{children}</p>,
    code: ({ className, children }) => {
      const block = /language-/.test(className ?? "") || String(children).includes("\n");
      return block ? (
        <code className="block font-mono text-13">{children}</code>
      ) : (
        <code className="rounded-[6px] bg-raised px-1 py-0.5 font-mono text-13">{children}</code>
      );
    },
    pre: ({ children }) => (
      <pre className="mt-1.5 max-w-full overflow-x-auto rounded-[10px] border border-line bg-bg p-3">{children}</pre>
    ),
    ul: ({ children }) => <ul className="mt-1 list-disc pl-5">{children}</ul>,
    ol: ({ children }) => <ol className="mt-1 list-decimal pl-5">{children}</ol>,
    blockquote: ({ children }) => <blockquote className="mt-1 border-l-2 border-line pl-3 text-muted">{children}</blockquote>,
    h1: ({ children }) => <p className="mt-1 font-display text-16 font-semibold">{children}</p>,
    h2: ({ children }) => <p className="mt-1 font-display text-16 font-semibold">{children}</p>,
    h3: ({ children }) => <p className="mt-1 font-semibold">{children}</p>,
    table: ({ children }) => (
      <div className="mt-1.5 overflow-x-auto">
        <table className="border-collapse text-13">{children}</table>
      </div>
    ),
    th: ({ children }) => <th className="border border-line px-2 py-1 text-left font-semibold">{children}</th>,
    td: ({ children }) => <td className="border border-line px-2 py-1">{children}</td>,
  };
}

/**
 * Safe markdown for chat: GitHub-flavored (code blocks, lists, tables, autolinks), no raw HTML, and no
 * remote images (they would leak who read a message). Mentions render as chips; your own is highlighted.
 */
export const Markdown = memo(function Markdown({
  message,
  me,
}: {
  message: Pick<Message, "body" | "mentions">;
  me: string | null;
}): ReactNode {
  const names = new Map(message.mentions.map((mention) => [mention.id, mention.name]));
  return (
    <div className="text-14 leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={["img"]}
        unwrapDisallowed
        urlTransform={urlTransform}
        components={components(me)}
      >
        {withMentionLinks(message.body, names)}
      </ReactMarkdown>
    </div>
  );
});
