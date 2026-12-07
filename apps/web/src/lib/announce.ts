/** Speaks a short message to screen readers through the polite live region in the root layout. */
export function announce(message: string): void {
  const region = document.getElementById("lumio-announcer");
  if (!region) {
    return;
  }
  // Clearing first makes repeated identical messages announce again.
  region.textContent = "";
  window.setTimeout(() => {
    region.textContent = message;
  }, 50);
}
