import { agendaNotesField, NOTES_FIELD, WHITEBOARD_FIELD, type AgendaItem } from "@lumio/shared";
import Collaboration from "@tiptap/extension-collaboration";
import { EditorContent, useEditor } from "@tiptap/react";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useMemo } from "react";
import * as Y from "yjs";
import { noteKit } from "@/features/notes/note-extensions";
import { BoardLoading, LazyBoard } from "@/features/whiteboard/Whiteboard";
import { api } from "@/lib/api";
import { matches } from "./transcript-logic";

type Note = { field: string; title: string; text: string };

/** The shared notes and whiteboard as the meeting left them, read only. */
export function RecapDocument({ sessionId, live, agenda, query }: { sessionId: string; live: boolean; agenda: AgendaItem[]; query: string }) {
  const stored = useQuery({
    queryKey: ["recap-document", sessionId],
    queryFn: () => api<{ state: string | null }>(`/sessions/${encodeURIComponent(sessionId)}/document`),
    refetchInterval: live ? 10_000 : false,
  });
  const state = stored.data?.state ?? null;
  const doc = useMemo(() => (state ? loadDocument(state) : null), [state]);

  if (stored.isError) {
    return <p className="text-14 text-muted">The notes and whiteboard could not be loaded.</p>;
  }
  if (!doc) {
    return null;
  }
  const notes = writtenNotes(doc, agenda).filter((note) => matches(query, note.title, note.text));
  const drawn = doc.getMap<{ isDeleted?: boolean }>(WHITEBOARD_FIELD);
  const hasDrawing = [...drawn.values()].some((element) => !element.isDeleted);

  return (
    <>
      {notes.length > 0 ? (
        <section aria-labelledby="notes-heading" className="flex flex-col gap-3">
          <h2 id="notes-heading" className="text-18">
            Notes
          </h2>
          {notes.map((note) => (
            <article key={`${note.field}:${state}`} data-testid="recap-note" className="rounded-panel border border-line bg-surface p-4">
              <h3 className="pb-2 text-12 font-semibold uppercase tracking-wide text-muted">{note.title}</h3>
              <ReadOnlyNote doc={doc} field={note.field} />
            </article>
          ))}
        </section>
      ) : null}
      {hasDrawing && !query ? (
        <section aria-labelledby="board-heading" className="flex flex-col gap-3">
          <h2 id="board-heading" className="text-18">
            Whiteboard
          </h2>
          <div className="h-[60dvh]">
            <Suspense fallback={<BoardLoading />}>
              <LazyBoard key={state} doc={doc} readOnly />
            </Suspense>
          </div>
        </section>
      ) : null}
    </>
  );
}

function ReadOnlyNote({ doc, field }: { doc: Y.Doc; field: string }) {
  const editor = useEditor({ extensions: [noteKit, Collaboration.configure({ document: doc, field })], editable: false, editorProps: { attributes: { class: "lumio-note" } } }, [
    doc,
    field,
  ]);
  return <EditorContent editor={editor} />;
}

function loadDocument(base64: string): Y.Doc {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
  return doc;
}

/** Note blocks that have something written in them, in agenda order. */
function writtenNotes(doc: Y.Doc, agenda: AgendaItem[]): Note[] {
  const known = [
    { field: NOTES_FIELD, title: "Meeting notes" },
    ...agenda.map((item) => ({ field: agendaNotesField(item.id), title: item.title })),
  ];
  // Notes written for an agenda item that was later removed are still part of the meeting.
  const removed = [...doc.share.keys()]
    .filter((name) => name.startsWith(`${NOTES_FIELD}:`) && !known.some((note) => note.field === name))
    .map((field) => ({ field, title: "Notes for a removed agenda item" }));
  return [...known, ...removed]
    .map((note) => ({ ...note, text: plainText(doc.getXmlFragment(note.field)) }))
    .filter((note) => note.text !== "");
}

const plainText = (fragment: Y.XmlFragment) =>
  fragment
    .toString()
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
