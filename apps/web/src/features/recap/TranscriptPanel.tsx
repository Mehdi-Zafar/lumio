import { Button, cn } from "@lumio/ui";
import { Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { formatPosition } from "@/lib/format";
import { highlight, matches, type Line } from "./transcript-logic";

export function Marked({ text, query }: { text: string; query: string }) {
  return highlight(text, query).map((part, index) =>
    part.match ? (
      <mark key={index} className="rounded-[4px] bg-accent text-on-accent">
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}

type Props = {
  lines: Line[];
  query: string;
  currentId: string | null;
  onPlay: (line: Line) => void;
  onDelete: (() => void) | null;
};

/** Who said what. A recorded line plays the video from that moment; the line being heard is marked. */
export function TranscriptPanel({ lines, query, currentId, onPlay, onDelete }: Props) {
  const shown = lines.filter((line) => matches(query, line.text, line.speakerName));
  const list = useRef<HTMLOListElement>(null);

  // Keeps the current line in view without scrolling the page itself.
  useEffect(() => {
    const container = list.current;
    const row = container?.querySelector<HTMLElement>("[aria-current=true]");
    if (!container || !row) {
      return;
    }
    const top = row.offsetTop - container.offsetTop;
    if (top < container.scrollTop || top + row.offsetHeight > container.scrollTop + container.clientHeight) {
      container.scrollTop = Math.max(0, top - container.clientHeight / 3);
    }
  }, [currentId]);

  return (
    <section aria-labelledby="transcript-heading" className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="transcript-heading" className="text-18">
          Transcript
        </h2>
        {onDelete && lines.length > 0 ? (
          <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden className="size-4" />} onClick={onDelete}>
            Delete transcript
          </Button>
        ) : null}
      </div>
      {lines.length === 0 ? <p className="text-14 text-muted">There is no transcript for this meeting.</p> : null}
      {lines.length > 0 && shown.length === 0 ? <p className="text-14 text-muted">No lines match your search.</p> : null}
      {shown.length > 0 ? (
        <ol ref={list} className="flex max-h-[70dvh] flex-col gap-1 overflow-y-auto rounded-panel border border-line bg-surface p-2">
          {shown.map((line) => (
            <li key={line.id} data-testid="transcript-line" aria-current={line.id === currentId ? "true" : undefined}>
              <TranscriptRow line={line} query={query} current={line.id === currentId} onPlay={onPlay} />
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function TranscriptRow({ line, query, current, onPlay }: { line: Line; query: string; current: boolean; onPlay: (line: Line) => void }) {
  // Time into the meeting, like the rest of the page, so the clock does not restart where a recording begins.
  const position = formatPosition(line.elapsed);
  const body = (
    <>
      <span className={cn("w-12 shrink-0 pt-0.5 font-mono text-12", line.play ? "text-accent-text" : "text-muted")}>{position}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-12 font-semibold text-muted">
          <Marked text={line.speakerName} query={query} />
        </span>
        <span className="block break-words text-14">
          <Marked text={line.text} query={query} />
        </span>
      </span>
    </>
  );
  const row = cn("flex w-full gap-3 rounded-control border-l-2 px-3 py-2 text-left", current ? "border-accent bg-raised" : "border-transparent");

  if (!line.play) {
    return <div className={row}>{body}</div>;
  }
  return (
    <button type="button" className={cn(row, "min-h-11 hover:bg-raised")} onClick={() => onPlay(line)}>
      <span className="sr-only">Play from {position}.</span>
      {body}
    </button>
  );
}
