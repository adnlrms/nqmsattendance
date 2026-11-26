/* Loaded in <head> before the page draws: re-applies the last chosen light/dark theme so there is no flash.
   Admin page: the admin's own choice. Attendee form: the theme the admin set for that workshop (remembered from the last visit). */
(function () {
  try {
    var w = /[?&]w=([^&#]+)/.exec(location.search);
    var key = /admin/.test(location.pathname) ? 'nqms.theme.admin' : 'nqms.theme.form.' + (w ? decodeURIComponent(w[1]) : '');
    var t = JSON.parse(localStorage.getItem(key) || 'null');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked: follow the device */ }
})();
