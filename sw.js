// AiEP Platform v145 Smart Split-Strategy Service Worker
const SHELL_CACHE = "aiep-shell-v145";
const STATIC_LIB_CACHE = "aiep-libs-v145";

const SHELL_FILES = [
  "./",
  "./index.html",
  "./host.html",
  "./play.html",
  "./manifest.json",
  "./play-manifest.json"
];

const IMMUTABLE_CDN_HOSTS = new Set([
  "www.gstatic.com",
  "cdnjs.cloudflare.com",
  "cdn.jsdelivr.net",
  "storage.googleapis.com"
]);

const BYPASS_HOST_PATTERNS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "generativelanguage.googleapis.com",
  "www.googleapis.com",
  "oauth2.googleapis.com",
  "accounts.google.com",
  "drive.google.com",
  "lh3.googleusercontent.com",
  "youtube.com",
  "ytimg.com",
  "wikipedia.org",
  "wikimedia.org",
  "openverse.org"
];

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then(cache =>
      Promise.allSettled(SHELL_FILES.map(u => cache.add(new Request(u, { cache: "reload" }))))
    )
  );
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k !== SHELL_CACHE && k !== STATIC_LIB_CACHE)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // 1) Instant Real-Time & Auth / API Bypass (0 interference with Firestore onSnapshot, Drive, Gemini)
  if (BYPASS_HOST_PATTERNS.some(h => url.hostname === h || url.hostname.endsWith("." + h))) {
    return;
  }

  // 2) Immutable External SDKs & HanziLookup Stroke Dictionaries -> Cache-First + Background Refresh
  if (IMMUTABLE_CDN_HOSTS.has(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_LIB_CACHE);
      const cached = await cache.match(req);
      const networkFetch = fetch(req).then(res => {
        if (res && (res.ok || res.type === "opaque")) {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      }).catch(() => null);
      if (cached) return cached;
      const fresh = await networkFetch;
      return fresh || Response.error();
    })());
    return;
  }

  // 3) Same-Origin App HTML & Manifests -> Strict Network-First (never traps users on stale code!)
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok) {
          cache.put(req, netRes.clone()).catch(() => {});
        }
        return netRes;
      } catch {
        const exact = await cache.match(req);
        if (exact) return exact;
        const cleanUrl = url.origin + url.pathname;
        const stripped = await cache.match(cleanUrl);
        if (stripped) return stripped;
        if (req.mode === "navigate") {
          const fallback = await cache.match("./play.html") || await cache.match("./index.html");
          if (fallback) return fallback;
        }
        return Response.error();
      }
    })());
  }
});
