import StarterKit from "@tiptap/starter-kit";

/** What a note can contain. Shared by the editor in the call and the read-only copy on the meeting page. */
export const noteKit = StarterKit.configure({
  // Undo comes from the shared document, so people only undo their own typing.
  undoRedo: false,
  // Other people's content is rendered for everyone, so notes hold text and structure only.
  link: false,
});
