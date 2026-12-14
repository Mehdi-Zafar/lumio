import { HocuspocusProvider } from "@hocuspocus/provider";
import { collabDocumentName } from "@lumio/shared";
import { createContext, useContext, useEffect, useState } from "react";
import * as Y from "yjs";

export type SharedDocument = {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  /** The saved content has arrived; editing before then could be overwritten. */
  synced: boolean;
  connected: boolean;
};

export const SharedDocumentContext = createContext<SharedDocument | null>(null);

export const useSharedDocument = () => useContext(SharedDocumentContext);

/** The notes and whiteboard of this session, kept in step with everyone else in the meeting. */
export function useSharedDocumentConnection(sessionId: string | undefined): SharedDocument | null {
  const [shared, setShared] = useState<SharedDocument | null>(null);

  useEffect(() => {
    if (!sessionId) {
      return;
    }
    const doc = new Y.Doc();
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const provider = new HocuspocusProvider({
      url: `${protocol}//${window.location.host}/ws/collab`,
      name: collabDocumentName(sessionId),
      document: doc,
      // The session cookie authenticates the socket; the protocol only needs a token to be present.
      token: "session",
      onSynced: () => setShared((current) => (current?.doc === doc ? { ...current, synced: true } : current)),
      onStatus: ({ status }) =>
        setShared((current) => (current?.doc === doc ? { ...current, connected: status === "connected" } : current)),
    });
    setShared({ doc, provider, synced: false, connected: false });
    return () => {
      provider.destroy();
      doc.destroy();
      setShared(null);
    };
  }, [sessionId]);

  return shared;
}
