/* global clients */
const cacheName = "qshift-offline-v2";
const assets = ["/offline.html", "/offline.js", "/qshift-192.png"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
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
  const title = payload.title && payload.title !== "Qshift" ? "Qshift · " + payload.title : "Qshift";
  event.waitUntil((async () => {
    const tag = payload.tag || "updates";
    const body = payload.body || "Bạn có thông báo mới.";
    await self.registration.showNotification(title, {
      body, icon: "/qshift-192.png", tag, data: payload.path,
      ...(tag.startsWith("soon:") ? { requireInteraction: true, renotify: true } : {}),
    });
    // A successful push request at the provider alone cannot confirm device receipt.
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const active = windows.filter(tab => tab.visibilityState === "visible");
    const tab = active.find(tab => tab.focused) || active[0];
    tab?.postMessage({ type: "qshift-push", tag, title, body, userId: payload.userId, sentAt: payload.sentAt });
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.notification.data;
  const allowed = ["/notifications", "/market", "/", "/attendance", "/payroll", "/shifts", "/shifts?swap=1"];
  const path = typeof target === "string" && (allowed.includes(target) ||
    /^\/availabilityPage\?month=([1-9]|1[0-2])&year=\d{4}$/.test(target) ||
    /^\/shifts\?date=\d{4}-\d{2}-\d{2}$/.test(target)) ? target : "/";
  event.waitUntil((async () => {
    const tabs = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = tabs.find(t => new URL(t.url).origin === self.location.origin);
    if (!tab) return clients.openWindow(path);
    await tab.focus();
    await tab.navigate(path);
  })());
});
