// Lumio's service worker shows push messages when no Lumio window is in view. It caches nothing: the app always
// loads fresh from the server.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const appWindows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

self.addEventListener("push", (event) => {
  let message;
  try {
    message = event.data.json();
  } catch {
    return;
  }
  event.waitUntil(
    appWindows().then((windows) => {
      // A visible window already shows the call or the message itself.
      if (windows.some((client) => client.visibilityState === "visible")) {
        return undefined;
      }
      return self.registration.showNotification(message.title, {
        body: message.body,
        tag: message.tag,
        renotify: true,
        requireInteraction: message.requireInteraction === true,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: message.url },
      });
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin);
  // Only ever open this app.
  const target = url.origin === self.location.origin ? url.href : self.location.origin;
  event.waitUntil(
    appWindows().then(async (windows) => {
      const open = windows[0];
      if (!open) {
        return self.clients.openWindow(target);
      }
      await open.focus();
      // A meeting in progress must not be reloaded away: the page decides whether to move.
      open.postMessage({ type: "lumio:open", url: url.pathname + url.search });
      return undefined;
    }),
  );
});
