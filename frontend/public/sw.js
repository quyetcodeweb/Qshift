/* global clients */
const cacheName = "qshift-offline-v1";
const assets = ["/offline.html", "/offline.js", "/qshift-192.png"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("qshift-offline-") && key !== cacheName) await caches.delete(key);
    }
    await clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (assets.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname).then(hit => hit || fetch(request)));
  } else if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
  }
});
self.addEventListener("push", event => {
  const payload = event.data?.json() || {};
  event.waitUntil(self.registration.showNotification("Qshift", {
    body: payload.body || "Bạn có thông báo mới.",
    icon: "/qshift-192.png", tag: payload.tag || "updates", data: payload.path,
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const path = ["/notifications", "/market", "/", "/attendance"].includes(event.notification.data) ? event.notification.data : "/";
  event.waitUntil((async () => {
    const tabs = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = tabs.find(t => new URL(t.url).origin === self.location.origin);
    if (!tab) return clients.openWindow(path);
    await tab.focus();
    await tab.navigate(path);
  })());
});
