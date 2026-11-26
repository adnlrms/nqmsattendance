/* Shared helpers: dates/times in Asia/Manila style, DOM helpers, icons. */
var NQMSUtil = (function () {
  'use strict';

  var LOCALES = { en: 'en-PH', fil: 'fil-PH' };

  function parseDate(s) { var p = s.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }

  function fmtDate(s, lang, opts) {
    if (!s) return '';
    opts = opts || { year: 'numeric', month: 'long', day: 'numeric' };
    opts.timeZone = 'UTC';
    try { return new Intl.DateTimeFormat(LOCALES[lang] || 'en-PH', opts).format(parseDate(s)); }
    catch (e) { return s; }
  }
  function fmtShortDate(s) { return fmtDate(s, 'en', { year: 'numeric', month: 'short', day: 'numeric' }); }
  function fmtWeekday(s, lang) { return fmtDate(s, lang, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }); }

  /** "November 24–26, 2026", "November 30 – December 2, 2026", "December 30, 2026 – January 2, 2027" (English, for the sheet). */
  function fmtRange(a, b) {
    if (!a) return '';
    if (!b || a === b) return fmtDate(a, 'en');
    var da = parseDate(a), db = parseDate(b);
    var M = function (d) { return new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'UTC' }).format(d); };
    if (da.getUTCFullYear() !== db.getUTCFullYear()) return fmtDate(a, 'en') + ' – ' + fmtDate(b, 'en');
    if (da.getUTCMonth() !== db.getUTCMonth()) return M(da) + ' ' + da.getUTCDate() + ' – ' + M(db) + ' ' + db.getUTCDate() + ', ' + db.getUTCFullYear();
    return M(da) + ' ' + da.getUTCDate() + '–' + db.getUTCDate() + ', ' + da.getUTCFullYear();
  }

  /** "16:45" → "4:45 PM" */
  function fmtTime(hhmm) {
    if (!hhmm) return '';
    var p = hhmm.split(':').map(Number);
    var h = p[0] % 12 || 12;
    return h + ':' + String(p[1]).padStart(2, '0') + ' ' + (p[0] < 12 ? 'AM' : 'PM');
  }

  function fullName(r) {
    var mi = r.middleInitial ? ' ' + r.middleInitial + '.' : '';
    return r.lastName + ', ' + r.firstName + mi;
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /** Tiny element builder: h('p', {class: 'x'}, 'text', child). Text is always set as text, never HTML. */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    });
    (function add(list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c == null || c === false) continue;
        if (Array.isArray(c)) { add(c); continue; }
        el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    })(Array.prototype.slice.call(arguments, 2));
    return el;
  }

  // One stroke icon set (24px, 1.75 stroke), static markup.
  var ICONS = {
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
    printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3h10v6M7 17H4v-7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7h-3"/><rect x="7" y="14" width="10" height="7"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
    auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/></svg>'
  };
  function icon(name) {
    var span = document.createElement('span');
    span.innerHTML = ICONS[name] || '';
    return span.firstChild;
  }

  /**
   * Pager: "Showing 21–40 of 87 attendees" + Previous / page numbers / Next. Returns an empty node for one page.
   * onGo(page) is called with the chosen page.
   */
  function pager(total, page, size, noun, onGo) {
    var pages = Math.ceil(total / size);
    if (pages <= 1) return document.createTextNode('');
    var from = (page - 1) * size + 1, to = Math.min(total, page * size);
    var nav = h('nav', { class: 'pager', 'aria-label': 'Pages of ' + noun });
    nav.appendChild(h('span', { class: 'pager__info', role: 'status', text: 'Showing ' + from + '–' + to + ' of ' + total + ' ' + noun }));
    var btns = h('div', { class: 'pager__pages' });
    function b(label, p, opts) {
      opts = opts || {};
      return h('button', { type: 'button', class: 'btn btn--sm', disabled: opts.disabled || null, 'aria-current': opts.current ? 'page' : null,
        'aria-label': opts.aria || ('Page ' + p), text: label, onclick: function () { onGo(p); } });
    }
    btns.appendChild(b('‹ Prev', page - 1, { disabled: page <= 1, aria: 'Previous page' }));
    var shown = {};
    [1, page - 1, page, page + 1, pages].forEach(function (p) { if (p >= 1 && p <= pages) shown[p] = true; });
    var last = 0;
    Object.keys(shown).map(Number).sort(function (a, c) { return a - c; }).forEach(function (p) {
      if (last && p - last > 1) btns.appendChild(h('span', { class: 'pager__gap', 'aria-hidden': 'true', text: '…' }));
      btns.appendChild(b(String(p), p, { current: p === page }));
      last = p;
    });
    btns.appendChild(b('Next ›', page + 1, { disabled: page >= pages, aria: 'Next page' }));
    nav.appendChild(btns);
    return nav;
  }

  /** theme: 'auto' | 'light' | 'dark'. Saves it under key so theme-boot.js can apply it before the next load. */
  function applyTheme(theme, key) {
    var root = document.documentElement;
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme); else root.removeAttribute('data-theme');
    if (key) store(key, theme === 'light' || theme === 'dark' ? theme : null);
    var dark = theme === 'dark' || (theme !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0a1f47' : '#0e2a5e');
  }

  /** Minimal stand-in for <dialog> on browsers without it (iOS < 15.4, old Android WebViews). */
  function dialogShim(d) {
    if (typeof d.showModal === 'function') return;
    d.classList.add('dialog-shim');
    d.showModal = function () { d.setAttribute('open', ''); };
    d.close = function () { d.removeAttribute('open'); };
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') d.close(); });
  }

  var toastTimer;
  function toast(msg, isError) {
    var old = document.querySelector('.toast');
    if (old) old.remove();
    var t = h('div', { class: 'toast' + (isError ? ' toast--err' : ''), role: isError ? 'alert' : 'status', text: msg });
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.remove(); }, isError ? 6000 : 3000);
  }

  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem(key) || 'null');
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { return null; }
    return value;
  }

  return {
    fmtDate: fmtDate, fmtShortDate: fmtShortDate, fmtWeekday: fmtWeekday, fmtRange: fmtRange, fmtTime: fmtTime,
    fullName: fullName, $: $, $all: $all, h: h, icon: icon, toast: toast, store: store, dialogShim: dialogShim, applyTheme: applyTheme, pager: pager
  };
})();
