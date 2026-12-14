import { Button } from "@lumio/ui";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import { Bold, Heading, Italic, List, ListOrdered } from "lucide-react";
import type { SharedDocument } from "@/features/collab/use-shared-document";
import { noteKit } from "./note-extensions";

/** Cursor colours are named after theme tokens, so each viewer sees them in their own theme. */
export const caretTones = ["accent", "teal", "danger"] as const;
export type Author = { name: string; tone: (typeof caretTones)[number] };

function renderCaret(user: Record<string, string>): HTMLElement {
  // The values come from another browser, so only known tones reach the stylesheet.
  const tone = caretTones.find((known) => known === user.tone) ?? "accent";
  const caret = document.createElement("span");
  caret.className = "lumio-caret";
  caret.style.borderColor = `var(--${tone})`;
  const label = document.createElement("span");
  label.className = "lumio-caret-label";
  label.style.borderColor = `var(--${tone})`;
  label.textContent = user.name ?? "";
  caret.append(label);
  return caret;
}

/** One block of shared notes, edited together. */
export function NoteEditor({ shared, field, label, author }: { shared: SharedDocument; field: string; label: string; author: Author }) {
  const editor = useEditor(
    {
      extensions: [
        noteKit,
        Collaboration.configure({ document: shared.doc, field }),
        CollaborationCaret.configure({
          provider: shared.provider,
          user: author,
          render: renderCaret,
          selectionRender: () => ({ class: "lumio-caret-selection" }),
        }),
      ],
      editorProps: {
        attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label, class: "lumio-note min-h-24 px-3 py-2" },
      },
    },
    [shared.doc, field],
  );

  return (
    <div className="flex flex-col rounded-card border border-line bg-raised focus-within:border-accent">
      {editor ? <Toolbar editor={editor} label={label} /> : null}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor, label }: { editor: Editor; label: string }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      heading: current.isActive("heading"),
      bullets: current.isActive("bulletList"),
      numbers: current.isActive("orderedList"),
    }),
  });
  const buttons = [
    { name: "Bold", icon: Bold, on: active.bold, run: () => editor.chain().focus().toggleBold().run() },
    { name: "Italic", icon: Italic, on: active.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { name: "Heading", icon: Heading, on: active.heading, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
    { name: "Bulleted list", icon: List, on: active.bullets, run: () => editor.chain().focus().toggleBulletList().run() },
    { name: "Numbered list", icon: ListOrdered, on: active.numbers, run: () => editor.chain().focus().toggleOrderedList().run() },
  ];
  return (
    <div role="toolbar" aria-label={`Formatting for ${label}`} className="flex flex-wrap gap-1 border-b border-line p-1">
      {buttons.map(({ name, icon: Icon, on, run }) => (
        <Button
          key={name}
          size="sm"
          variant="ghost"
          aria-label={name}
          aria-pressed={on}
          className={on ? "bg-surface" : ""}
          icon={<Icon aria-hidden className="size-4" />}
          onClick={run}
        />
      ))}
    </div>
  );
}
