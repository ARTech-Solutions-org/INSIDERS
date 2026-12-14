/**
 * sw.js — Unified Service Worker for INSIDERS.
 *
 * Handles PWA App Shell caching ("Add to Home Screen") AND Firebase Cloud Messaging.
 */

// 1. PWA App Shell Caching
const CACHE_NAME = "insiders-shell-v11";
const SHELL_ASSETS = ["/", "/pwa-icon-192.png", "/pwa-icon-512.png", "/favicon.svg", "/favicon-white.svg", "/manifest.json", "/splash.mp4"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // API and cross-origin requests must never receive the cached app shell.
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname.startsWith("/api/") || event.request.mode !== "navigate") return;

  event.respondWith(
    fetch(event.request).catch(() =>
      caches.match(event.request).then((cached) => cached ?? caches.match("/"))
    )
  );
});

// 2. Firebase Cloud Messaging (FCM)
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");

const params = new URL(self.location).searchParams;

if (params.get('apiKey')) {
  firebase.initializeApp({
    apiKey:            params.get('apiKey'),
    authDomain:        params.get('authDomain'),
    projectId:         params.get('projectId'),
    storageBucket:     params.get('storageBucket'),
    messagingSenderId: params.get('messagingSenderId'),
    appId:             params.get('appId'),
  });

  const messaging = firebase.messaging();

  // We DO NOT manually showNotification here.
  // The Firebase SDK will automatically display the notification because the payload includes `notification`.
  // We only listen for notificationclick to handle navigation.

  self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    
    // Determine the URL to open
    let targetUrl = "/";
    if (event.notification.data?.type === "broadcast") {
      targetUrl = "/notifications";
    } else if (event.notification.data?.type === "event_reminder" && event.notification.data?.eventId) {
      targetUrl = `/event/${event.notification.data.eventId}`;
    }

    const urlToOpen = new URL(targetUrl, self.location.origin).href;

    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
        // If a window is already open, focus it and navigate
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i];
          if (client.url && "focus" in client) {
            client.navigate(urlToOpen);
            return client.focus();
          }
        }
        
        // If no window is open, open a new one
        if (self.clients.openWindow) {
          return self.clients.openWindow(urlToOpen);
        }
      })
    );
  });
}
