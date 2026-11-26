/*
 * Talks to the Apps Script web app. When NQMS_CONFIG.API_URL is empty the app runs in demo mode:
 * the same rules (core.js) run in the browser against localStorage, so everything can be tried
 * without a Google account. Demo admin passcode: "demo".
 */
var NQMSApi = (function () {
  'use strict';
  var cfg = window.NQMS_CONFIG || {};
  var demo = !cfg.API_URL;
  var DEMO_KEY = 'nqms.demo.v1';
  var env = null;

  function manilaNow() {
    var parts = {};
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    var date = parts.year + '-' + parts.month + '-' + parts.day;
    var time = parts.hour + ':' + parts.minute;
    return { date: date, time: time, stamp: date + 'T' + time + ':' + parts.second + '+08:00' };
  }

  function randomId(len) {
    var a = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, len);
  }

  function demoEnv() {
    if (env) return env;
    var store = NQMSMemoryStore({
      load: function () { try { return JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); } catch (e) { return null; } },
      save: function (s) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(s)); } catch (e) { /* storage full or blocked: keep in memory */ } }
    });
    env = {
      store: store, now: manilaNow,
      uuid: function () { return randomId(32); },
      shortId: function () { return randomId(10); },
      checkPasscode: function (p) { if (p !== 'demo') { var e = new Error('BAD_PASSCODE'); e.code = 'BAD_PASSCODE'; throw e; } return true; }
    };
    if (!store.getWorkshops().length) seedDemo(env);
    return env;
  }

  // Demo only: one sample workshop around today so the form can be tried immediately.
  function seedDemo(e) {
    var today = manilaNow().date;
    var w = {
      id: 'sample', title: 'Sample Workshop on NQMS Documentation (demo)', venue: 'SDO Agusan del Norte Conference Hall, Butuan City',
      startDate: NQMS.addDays(today, -1), endDate: NQMS.addDays(today, 1), accommodation: false,
      defaultDivision: 'Agusan del Norte', focalPerson: 'Sample Focal Person', office: 'Learning Resource Management Section (LRMS)',
      roomBy: 'attendee', taBy: 'attendee', accomplished: [], status: 'open', createdAt: today, updatedAt: today,
      // wide demo windows so the form can be tried most of the day; real workshops default to 6–8 AM / 12–1 PM
      timeInStart: '05:00', timeInEnd: '11:59', timeOutStart: '12:00', timeOutEnd: '21:00'
    };
    e.store.putWorkshop(w);
  }

  function call(action, payload) {
    var req = Object.assign({ action: action }, payload || {});
    if (demo) {
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(NQMS.handle(JSON.parse(JSON.stringify(req)), demoEnv())); }, 250);
      });
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.resolve({ ok: false, error: { code: 'OFFLINE' } });
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : null;
    return fetch(cfg.API_URL, {
      method: 'POST',
      // text/plain keeps this a "simple" request, so Apps Script needs no CORS preflight.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(req),
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function () {
      return { ok: false, error: { code: 'NETWORK' } };
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res;
    });
  }

  return { call: call, isDemo: demo, manilaNow: manilaNow };
})();
