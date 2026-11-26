/* Service worker for the installable admin app only (scope ./admin). The attendee form is not cached or controlled.
   Network first so updates show right away; the cached copy is used when offline. API calls to Google are never touched. */
var CACHE = 'nqms-admin-v5';
var SHELL = [
  'admin.html', 'admin.webmanifest', 'css/app.css',
  'js/theme-boot.js', 'js/config.js', 'js/core.js', 'js/memory-store.js', 'js/common.js', 'js/api.js', 'js/docx-fill.js', 'js/admin.js', 'js/admin-views.js',
  'vendor/qrcode.js', 'vendor/jszip.min.js', 'vendor/jspdf.umd.min.js', 'js/lrito.js',
  'templates/attendance-no-accommodation.docx', 'templates/attendance-with-accommodation.docx',
  'assets/mark.png', 'assets/logo.png', 'assets/logo-64.png', 'assets/icon-192.png',
  'fonts/montserrat-latin-700-normal.woff2', 'fonts/montserrat-latin-800-normal.woff2', 'fonts/montserrat-latin-800-italic.woff2'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('nqms-admin-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(fetch(req).then(function (res) {
    if (res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || caches.match('admin.html'); });
  }));
});
