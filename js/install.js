/* Makes the admin console installable (Android, Windows, macOS, ChromeOS via the browser prompt; iPhone/iPad via
   Share → Add to Home Screen). Only admin.html loads this file, so the attendee form is never offered for install. */
(function () {
  'use strict';
  var btn = document.getElementById('install-btn');
  var deferred = null;
  var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('admin-sw.js', { scope: './admin' }).catch(function () { /* blocked (sandbox, private mode): app still works online */ });
    });
  }
  if (standalone || !btn) return;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });
  window.addEventListener('appinstalled', function () { btn.hidden = true; deferred = null; });

  // iOS/iPadOS Safari has no install prompt: show the Add to Home Screen steps instead.
  var ua = navigator.userAgent || '';
  var iOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) btn.hidden = false;

  btn.addEventListener('click', function () {
    if (deferred) {
      deferred.prompt();
      deferred.userChoice.then(function (c) { if (c.outcome === 'accepted') btn.hidden = true; deferred = null; });
    } else {
      document.getElementById('install-dialog').showModal();
    }
  });
})();
