declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}

// The drawing library fetches its fonts from a public CDN unless told otherwise. Must run before it loads.
window.EXCALIDRAW_ASSET_PATH = new URL(`${import.meta.env.BASE_URL}excalidraw/`, window.location.origin).href;

export {};
