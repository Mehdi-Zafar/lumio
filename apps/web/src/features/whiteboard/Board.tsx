import "./asset-path";
import { CaptureUpdateAction, Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";
import { WHITEBOARD_FIELD } from "@lumio/shared";
import { useCallback, useEffect, useState } from "react";
import type * as Y from "yjs";
import { useThemeStore } from "@/lib/theme-store";
import { changedElements, mergeElements } from "./whiteboard-sync";

/** Marks changes this screen wrote, so they are not applied back to itself. */
const FROM_HERE = Symbol("whiteboard");

/** The shared drawing surface. `readOnly` shows it on the meeting page. */
export default function Board({ doc, readOnly = false }: { doc: Y.Doc; readOnly?: boolean }) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const theme = useThemeStore((state) => state.resolved);
  /** The library empties the scene while it starts up; shapes applied before then would be lost. */
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!api || !loaded) {
      return;
    }
    const shapes = doc.getMap<ExcalidrawElement>(WHITEBOARD_FIELD);
    const apply = () => {
      // Copies, because the drawing library changes shapes in place.
      const incoming = [...shapes.values()].map((element) => structuredClone(element));
      api.updateScene({
        elements: mergeElements(api.getSceneElementsIncludingDeleted(), incoming),
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    };
    const onChange = (_event: unknown, transaction: Y.Transaction) => {
      if (transaction.origin !== FROM_HERE) {
        apply();
      }
    };
    apply();
    if (readOnly) {
      api.scrollToContent(undefined, { fitToContent: true });
    }
    shapes.observe(onChange);
    return () => shapes.unobserve(onChange);
  }, [api, loaded, doc, readOnly]);

  const publish = useCallback(
    (elements: readonly ExcalidrawElement[]) => {
      // The first change is reported once start-up has finished.
      setLoaded(true);
      if (readOnly) {
        return;
      }
      const shapes = doc.getMap<ExcalidrawElement>(WHITEBOARD_FIELD);
      const changed = changedElements(elements, (id) => shapes.get(id));
      if (changed.length > 0) {
        doc.transact(() => {
          for (const element of changed) {
            shapes.set(element.id, structuredClone(element));
          }
        }, FROM_HERE);
      }
    },
    [doc, readOnly],
  );

  return (
    <div data-testid="whiteboard" className="lumio-board size-full overflow-hidden rounded-tile border border-line">
      <Excalidraw
        excalidrawAPI={setApi}
        onChange={publish}
        theme={theme}
        viewModeEnabled={readOnly}
        validateEmbeddable={false}
        UIOptions={{
          tools: { image: false },
          canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false, changeViewBackgroundColor: false },
        }}
      >
        {/* Replaces the library's own menu, which links out to other sites. */}
        <MainMenu>{readOnly ? null : <MainMenu.DefaultItems.ClearCanvas />}</MainMenu>
      </Excalidraw>
    </div>
  );
}
