/*
 * NQMS Attendance — core rules.
 * The same file runs in Google Apps Script (copied to apps-script/Core.gs by `npm run sync`)
 * and in the browser demo mode (web/js/core.js). Storage, clock, IDs and passcode checks
 * are supplied by the environment, so this file has no Google- or browser-specific calls.
 */
var NQMS = (function () {
  'use strict';

  var LIMITS = {
    title: 200, venue: 200, division: 80, lastName: 60, firstName: 60,
    middleInitial: 3, station: 120, travelAuthority: 40, room: 20, focalPerson: 120, office: 120
  };
  var ROOM_FIELDS = ['checkIn', 'checkOut', 'room'];
  // Workshop-wide values the admin enters once for everyone (field on the workshop → field on each attendee row).
  var DEFAULT_FIELDS = { allCheckIn: 'checkIn', allCheckOut: 'checkOut', allRoom: 'room', allTA: 'travelAuthority' };
  var MAX_DAYS = 31;
  // Default sign-in windows (Manila time). Admin can change them per workshop.
  var DEFAULT_WINDOWS = { timeInStart: '06:00', timeInEnd: '08:00', timeOutStart: '12:00', timeOutEnd: '13:00' };
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  var CONTACT_RE = /^09\d{9}$/;

  function fail(code, field) {
    var e = new Error(code + (field ? ':' + field : ''));
    e.code = code;
    if (field) e.field = field;
    throw e;
  }

  function text(value, field, opts) {
    opts = opts || {};
    var v = value == null ? '' : String(value);
    v = v.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!v && opts.required) fail('REQUIRED', field);
    var max = LIMITS[field];
    if (max && v.length > max) fail('TOO_LONG', field);
    return v;
  }

  function isValidDate(s) {
    if (!DATE_RE.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  function date(value, field, required) {
    var v = value == null ? '' : String(value).trim();
    if (!v) { if (required) fail('REQUIRED', field); return ''; }
    if (!isValidDate(v)) fail('INVALID_DATE', field);
    return v;
  }

  function time(value, field) {
    var v = value == null ? '' : String(value).trim();
    if (!v) return '';
    if (!TIME_RE.test(v)) fail('INVALID_TIME', field);
    return v;
  }

  function addDays(s, n) {
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }

  function workshopDates(w) {
    var out = [];
    for (var d = w.startDate; d <= w.endDate && out.length <= MAX_DAYS; d = addDays(d, 1)) out.push(d);
    return out;
  }

  function nameKey(lastName, firstName) {
    function norm(s) {
      return String(s || '').toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9ñ]+/g, ' ').trim();
    }
    return norm(lastName) + '|' + norm(firstName);
  }

  /** Travel Authority is a Yes/No answer. Older free-text entries (TA numbers) read as Yes. */
  function yesNo(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (/^(no|n|false|wala|none|hindi)$/i.test(s)) return 'No';
    return 'Yes';
  }

  function toBool(v) {
    return v === true || v === 'true' || v === 'TRUE' || v === 1 || v === '1';
  }

  /* ---------- validation ---------- */

  function cleanWorkshop(input, existing) {
    input = input || {};
    var w = {
      id: existing ? existing.id : '',
      title: text(input.title, 'title', { required: true }),
      venue: text(input.venue, 'venue', { required: true }),
      startDate: date(input.startDate, 'startDate', true),
      endDate: date(input.endDate, 'endDate', true),
      accommodation: toBool(input.accommodation),
      defaultDivision: text(input.defaultDivision, 'division'),
      focalPerson: text(input.focalPerson, 'focalPerson', { required: true }),
      office: text(input.office, 'office', { required: true }),
      roomBy: input.roomBy === 'admin' ? 'admin' : 'attendee',
      taBy: input.taBy === 'admin' ? 'admin' : 'attendee',
      theme: input.theme === 'light' || input.theme === 'dark' ? input.theme : 'auto',
      status: input.status === 'closed' ? 'closed' : 'open',
      accomplished: existing ? accomplishedList(existing) : [],
      timeInStart: time(input.timeInStart, 'timeInStart') || DEFAULT_WINDOWS.timeInStart,
      timeInEnd: time(input.timeInEnd, 'timeInEnd') || DEFAULT_WINDOWS.timeInEnd,
      timeOutStart: time(input.timeOutStart, 'timeOutStart') || DEFAULT_WINDOWS.timeOutStart,
      timeOutEnd: time(input.timeOutEnd, 'timeOutEnd') || DEFAULT_WINDOWS.timeOutEnd,
      allCheckIn: date(input.allCheckIn, 'allCheckIn', false),
      allCheckOut: date(input.allCheckOut, 'allCheckOut', false),
      allRoom: text(input.allRoom, 'room'),
      allTA: yesNo(input.allTA),
      createdAt: existing ? existing.createdAt : '',
      updatedAt: ''
    };
    if (w.endDate < w.startDate) fail('END_BEFORE_START', 'endDate');
    if (w.timeInEnd <= w.timeInStart) fail('WINDOW_ORDER', 'timeInEnd');
    if (w.timeOutEnd <= w.timeOutStart) fail('WINDOW_ORDER', 'timeOutEnd');
    if (w.timeOutStart < w.timeInEnd) fail('WINDOWS_OVERLAP', 'timeOutStart');
    if (workshopDates(w).length > MAX_DAYS) fail('TOO_MANY_DAYS', 'endDate');
    if (w.allCheckIn && w.allCheckOut && w.allCheckOut < w.allCheckIn) fail('CHECKOUT_BEFORE_CHECKIN', 'allCheckOut');
    if (!w.accommodation || w.roomBy !== 'admin') { w.allCheckIn = ''; w.allCheckOut = ''; w.allRoom = ''; }
    if (w.taBy !== 'admin') w.allTA = '';
    return w;
  }

  function accomplishedList(w) {
    var a = w.accomplished;
    if (Array.isArray(a)) return a.slice();
    return String(a || '').split(',').map(function (x) { return x.trim(); }).filter(isValidDate);
  }

  /** Fields the admin fills in for this workshop (attendees don't see them on the form). */
  function adminOwned(w) {
    var out = [];
    if (w.accommodation && w.roomBy === 'admin') out = out.concat(ROOM_FIELDS);
    if (w.taBy === 'admin') out.push('travelAuthority');
    return out;
  }

  /** The value the admin set for everyone, for each admin-owned row field. */
  function workshopDefaults(w) {
    var out = {};
    var owned = adminOwned(w);
    Object.keys(DEFAULT_FIELDS).forEach(function (k) { var f = DEFAULT_FIELDS[k]; if (owned.indexOf(f) >= 0) out[f] = w[k] || ''; });
    return out;
  }

  /** actor: 'attendee' (the public form) or 'admin'. Admin may leave stay dates blank to fill in later. */
  function cleanPerson(input, workshop, actor) {
    input = input || {};
    var p = {
      lastName: text(input.lastName, 'lastName', { required: true }),
      firstName: text(input.firstName, 'firstName', { required: true }),
      middleInitial: text(input.middleInitial, 'middleInitial').replace(/\.+$/, ''),
      sex: input.sex === 'Male' || input.sex === 'Female' ? input.sex : fail(input.sex ? 'INVALID' : 'REQUIRED', 'sex'),
      division: text(input.division, 'division', { required: true }),
      station: text(input.station, 'station', { required: true }),
      contact: String(input.contact == null ? '' : input.contact).replace(/[\s-]/g, ''),
      travelAuthority: yesNo(input.travelAuthority),
      checkIn: '', checkOut: '', room: ''
    };
    if (actor !== 'admin' && workshop.taBy !== 'admin' && !p.travelAuthority) fail('REQUIRED', 'travelAuthority');
    if (p.contact.indexOf('+639') === 0) p.contact = '0' + p.contact.slice(3);
    if (!p.contact) fail('REQUIRED', 'contact');
    if (!CONTACT_RE.test(p.contact)) fail('INVALID_CONTACT', 'contact');
    if (workshop.accommodation) {
      var need = actor !== 'admin' && workshop.roomBy !== 'admin';
      p.checkIn = date(input.checkIn, 'checkIn', need);
      p.checkOut = date(input.checkOut, 'checkOut', need);
      if (p.checkIn && p.checkOut && p.checkOut < p.checkIn) fail('CHECKOUT_BEFORE_CHECKIN', 'checkOut');
      p.room = text(input.room, 'room');
    }
    return p;
  }

  /* ---------- sign-in windows ---------- */

  function schedule(w) {
    var o = {};
    Object.keys(DEFAULT_WINDOWS).forEach(function (k) { o[k] = TIME_RE.test(w[k] || '') ? w[k] : DEFAULT_WINDOWS[k]; });
    return o;
  }

  /** 'in', 'out' or '' for a time of day. Both ends are included (06:00–08:00 accepts 08:00, not 08:01). */
  function windowAt(sch, t) {
    if (t >= sch.timeInStart && t <= sch.timeInEnd) return 'in';
    if (t >= sch.timeOutStart && t <= sch.timeOutEnd) return 'out';
    return '';
  }

  /** The next time the form opens: { kind: 'in'|'out', date, start, end } or null when the workshop is over. */
  function nextOpening(w, now) {
    var sch = schedule(w);
    var dates = workshopDates(w);
    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      if (d < now.date) continue;
      if (d > now.date || now.time < sch.timeInStart) return { kind: 'in', date: d, start: sch.timeInStart, end: sch.timeInEnd };
      if (now.time < sch.timeOutStart) return { kind: 'out', date: d, start: sch.timeOutStart, end: sch.timeOutEnd };
    }
    return null;
  }

  /* ---------- views ---------- */

  function publicWorkshop(w, now) {
    var dates = workshopDates(w);
    var idx = dates.indexOf(now.date);
    var sch = schedule(w);
    var win = windowAt(sch, now.time);
    var reason = '';
    if (w.status === 'closed') reason = 'CLOSED';
    else if (now.date < w.startDate) reason = 'NOT_STARTED';
    else if (now.date > w.endDate) reason = 'ENDED';
    else if (!win) reason = nextOpening(w, now) ? 'OUTSIDE_WINDOW' : 'ENDED';
    return {
      schedule: sch, window: reason ? '' : win, next: reason === 'CLOSED' ? null : nextOpening(w, now),
      id: w.id, title: w.title, venue: w.venue, startDate: w.startDate, endDate: w.endDate,
      accommodation: !!w.accommodation, defaultDivision: w.defaultDivision || '',
      focalPerson: w.focalPerson || '', office: w.office || '',
      roomBy: w.roomBy === 'admin' ? 'admin' : 'attendee', taBy: w.taBy === 'admin' ? 'admin' : 'attendee',
      theme: w.theme === 'light' || w.theme === 'dark' ? w.theme : 'auto',
      status: w.status, today: now.date, now: now.time,
      dayNumber: idx + 1, dayCount: dates.length,
      open: !reason, reason: reason
    };
  }

  function mustGetWorkshop(store, id) {
    var w = id ? store.getWorkshop(String(id)) : null;
    if (!w) fail('WORKSHOP_NOT_FOUND');
    return w;
  }

  /* ---------- actions ---------- */

  var publicActions = {
    workshop: function (req, env) {
      var w = mustGetWorkshop(env.store, req.id);
      var out = publicWorkshop(w, env.now());
      if (req.lastName && req.firstName && req.contact) {
        var rec = env.store.findAttendance(w.id, out.today, nameKey(req.lastName, req.firstName));
        var contact = String(req.contact).replace(/[\s-]/g, '');
        if (rec && rec.contact === contact) out.me = { timeIn: rec.timeIn || '', timeOut: rec.timeOut || '' };
      }
      return out;
    },

    submit: function (req, env) {
      if (!toBool(req.consent)) fail('CONSENT_REQUIRED', 'consent');
      return env.store.withLock(function () {
        var w = mustGetWorkshop(env.store, req.workshopId);
        var now = env.now();
        var info = publicWorkshop(w, now);
        if (!info.open) fail(info.reason);
        var p = cleanPerson(req.person, w, 'attendee');
        var key = nameKey(p.lastName, p.firstName);
        var owned = adminOwned(w);
        owned.forEach(function (f) { delete p[f]; });
        var rec = env.store.findAttendance(w.id, now.date, key);
        if (!rec) {
          // Admin-provided room / TA: this person's earlier days first, else the value set for everyone.
          var defs = workshopDefaults(w);
          var prev = owned.length ? env.store.getAttendance(w.id, '').filter(function (r) { return r.nameKey === key; })
            .sort(function (a, b) { return a.date < b.date ? 1 : -1; })[0] : null;
          owned.forEach(function (f) { p[f] = (prev && prev[f]) || defs[f] || ''; });
          var isIn = info.window === 'in';
          rec = merge({ id: env.uuid(), workshopId: w.id, date: now.date, nameKey: key,
            timeIn: isIn ? now.time : '', timeOut: isIn ? '' : now.time, source: 'form', createdAt: now.stamp, updatedAt: now.stamp }, p);
          env.store.putAttendance(rec);
          // Time out without a time in (missed the morning window): recorded, and flagged for the focal person.
          return { result: isIn ? 'time_in' : 'time_out', missedIn: !isIn, timeIn: rec.timeIn, timeOut: rec.timeOut,
            date: now.date, dayNumber: info.dayNumber, dayCount: info.dayCount };
        }
        if (rec.timeOut) {
          return { result: 'done', timeIn: rec.timeIn, timeOut: rec.timeOut, date: now.date };
        }
        if (info.window === 'in') {
          return { result: 'already_in', timeIn: rec.timeIn, date: now.date };
        }
        rec = merge(merge({}, rec), p);
        rec.timeOut = now.time;
        rec.updatedAt = now.stamp;
        env.store.putAttendance(rec);
        return { result: 'time_out', timeIn: rec.timeIn, timeOut: rec.timeOut, date: now.date, dayNumber: info.dayNumber, dayCount: info.dayCount };
      });
    }
  };

  var adminActions = {
    login: function () { return { ok: true }; },

    /** One call for the admin page: all workshops plus the rows of one of them (saves round trips). */
    bootstrap: function (req, env) {
      var list = adminActions.listWorkshops(req, env);
      var id = String(req.include || '');
      var pick = list.filter(function (w) { return w.id === id; })[0] || list[0];
      return { workshops: list, current: pick ? { workshop: pick, rows: env.store.getAttendance(pick.id, '') } : null };
    },

    listWorkshops: function (req, env) {
      var all = env.store.getWorkshops();
      var counts = env.store.countAttendance();
      var today = env.now().date;
      return all.map(function (w) {
        var c = counts[w.id] || {};
        return decorate(w, today, { counts: c });
      }).sort(function (a, b) { return a.startDate < b.startDate ? 1 : a.startDate > b.startDate ? -1 : 0; });
    },

    saveWorkshop: function (req, env) {
      return env.store.withLock(function () {
        var input = req.workshop || {};
        var existing = input.id ? env.store.getWorkshop(String(input.id)) : null;
        if (input.id && !existing) fail('WORKSHOP_NOT_FOUND');
        var w = cleanWorkshop(input, existing);
        var now = env.now();
        if (!existing) { w.id = env.shortId(); w.createdAt = now.stamp; }
        w.updatedAt = now.stamp;
        env.store.putWorkshop(w);
        // "Enter once, good for all": push changed workshop-wide values to attendee rows. Rows the admin set
        // differently for one person keep their value unless overwriteAll is ticked.
        var applied = 0;
        if (existing) {
          var defs = workshopDefaults(w), changed = [];
          var overwrite = toBool(req.overwriteAll);
          env.store.getAttendance(w.id, '').forEach(function (r) {
            var touched = false;
            Object.keys(DEFAULT_FIELDS).forEach(function (k) {
              var f = DEFAULT_FIELDS[k];
              if (!(f in defs)) return;
              var oldDef = existing[k] || '', cur = r[f] || '';
              if (cur === defs[f]) return;
              if (overwrite || !cur || cur === oldDef) { r[f] = defs[f]; touched = true; }
            });
            if (touched) { r.updatedAt = now.stamp; changed.push(r); }
          });
          if (changed.length) env.store.putAttendanceMany(changed);
          applied = changed.length;
        }
        return decorate(w, now.date, { applied: applied });
      });
    },

    deleteWorkshop: function (req, env) {
      return env.store.withLock(function () {
        var w = mustGetWorkshop(env.store, req.id);
        if (String(req.confirm || '') !== 'DELETE') fail('CONFIRM_REQUIRED');
        var removed = env.store.deleteWorkshop(w.id);
        return { deleted: w.id, rows: removed };
      });
    },

    listAttendance: function (req, env) {
      var w = mustGetWorkshop(env.store, req.workshopId);
      var rows = env.store.getAttendance(w.id, req.date ? date(req.date, 'date', true) : '');
      return { workshop: decorate(w, env.now().date), rows: rows };
    },

    markAccomplished: function (req, env) {
      return env.store.withLock(function () {
        var w = mustGetWorkshop(env.store, req.workshopId);
        var d = date(req.date, 'date', true);
        if (workshopDates(w).indexOf(d) < 0) fail('DATE_OUTSIDE_WORKSHOP', 'date');
        var list = accomplishedList(w).filter(function (x) { return x !== d; });
        if (toBool(req.done)) list.push(d);
        list.sort();
        w.accomplished = list;
        w.updatedAt = env.now().stamp;
        env.store.putWorkshop(w);
        return decorate(w, env.now().date);
      });
    },

    analytics: function (req, env) {
      return analytics(env.store.getWorkshops(), env.store.getAllAttendance(), env.now().date, String(req.year || ''));
    },

    saveEntry: function (req, env) {
      return env.store.withLock(function () {
        var input = req.entry || {};
        var w = mustGetWorkshop(env.store, input.workshopId);
        var d = date(input.date, 'date', true);
        if (workshopDates(w).indexOf(d) < 0) fail('DATE_OUTSIDE_WORKSHOP', 'date');
        var p = cleanPerson(input, w, 'admin');
        var key = nameKey(p.lastName, p.firstName);
        var tIn = time(input.timeIn, 'timeIn');
        var tOut = time(input.timeOut, 'timeOut');
        if (tIn && tOut && tOut < tIn) fail('TIMEOUT_BEFORE_TIMEIN', 'timeOut');
        var now = env.now();
        var existing = input.id ? env.store.getAttendanceById(String(input.id)) : null;
        if (input.id && !existing) fail('ENTRY_NOT_FOUND');
        var dup = env.store.findAttendance(w.id, d, key);
        if (dup && (!existing || dup.id !== existing.id)) fail('DUPLICATE', 'lastName');
        var rec = merge(existing ? merge({}, existing) : {
          id: env.uuid(), workshopId: w.id, source: 'admin', createdAt: now.stamp
        }, p);
        // New walk-ins get the workshop-wide room / TA when the admin left those blank.
        if (!existing) { var defs = workshopDefaults(w); Object.keys(defs).forEach(function (f) { if (!p[f]) rec[f] = defs[f]; }); }
        rec.date = d; rec.nameKey = key; rec.timeIn = tIn; rec.timeOut = tOut; rec.updatedAt = now.stamp;
        var batch = [rec];
        if (toBool(input.applyToAllDays)) {
          var shared = ROOM_FIELDS.concat(['travelAuthority']);
          env.store.getAttendance(w.id, '').forEach(function (o) {
            if (o.nameKey !== key || o.id === rec.id) return;
            var changed = false;
            shared.forEach(function (f) { if ((o[f] || '') !== (rec[f] || '')) { o[f] = rec[f] || ''; changed = true; } });
            if (changed) { o.updatedAt = now.stamp; batch.push(o); }
          });
        }
        env.store.putAttendanceMany(batch);
        // Return the workshop's fresh rows so the admin page can redraw without another request.
        return { entry: rec, rows: env.store.getAttendance(w.id, '') };
      });
    },

    deleteEntry: function (req, env) {
      return env.store.withLock(function () {
        var rec = env.store.getAttendanceById(String(req.id || ''));
        if (!rec) fail('ENTRY_NOT_FOUND');
        env.store.deleteAttendance(rec.id);
        return { deleted: rec.id, rows: env.store.getAttendance(rec.workshopId, '') };
      });
    }
  };

  function phaseOf(w, today) {
    if (today < w.startDate) return 'upcoming';
    if (today > w.endDate) return 'finished';
    return 'ongoing';
  }

  function decorate(w, today, extra) {
    var o = merge(merge({}, w), schedule(w));
    o = merge(o, { dates: workshopDates(w), accomplished: accomplishedList(w), phase: phaseOf(w, today),
      roomBy: w.roomBy === 'admin' ? 'admin' : 'attendee', taBy: w.taBy === 'admin' ? 'admin' : 'attendee' });
    return extra ? merge(o, extra) : o;
  }

  function tally(map, key) { if (key) map[key] = (map[key] || 0) + 1; }
  function ranked(map, labels) {
    return Object.keys(map).map(function (k) { return { name: labels ? labels[k] : k, count: map[k] }; })
      .sort(function (a, b) { return b.count - a.count || (a.name < b.name ? -1 : 1); });
  }

  /** Participation numbers. A person = same last + first name (nameKey). year: 'YYYY' or '' for all. */
  function analytics(workshops, rows, today, year) {
    var years = {};
    workshops.forEach(function (w) { years[w.startDate.slice(0, 4)] = true; });
    var ws = workshops.filter(function (w) { return !year || w.startDate.slice(0, 4) === year; });
    var ids = {};
    ws.forEach(function (w) { ids[w.id] = w; });
    rows = rows.filter(function (r) { return ids[r.workshopId]; });

    var people = {}, perWorkshop = {}, byMonth = {};
    rows.forEach(function (r) {
      var p = people[r.nameKey] || (people[r.nameKey] = { sex: r.sex, division: r.division, station: r.station, workshops: {}, days: 0 });
      p.workshops[r.workshopId] = true; p.days++;
      p.sex = r.sex || p.sex; p.division = r.division || p.division; p.station = r.station || p.station;
      var pw = perWorkshop[r.workshopId] || (perWorkshop[r.workshopId] = { people: {}, days: 0, female: {}, male: {} });
      pw.people[r.nameKey] = true; pw.days++;
      if (r.sex === 'Female') pw.female[r.nameKey] = true;
      if (r.sex === 'Male') pw.male[r.nameKey] = true;
      var m = ids[r.workshopId].startDate.slice(0, 7);
      (byMonth[m] = byMonth[m] || {})[r.nameKey] = true;
    });

    var keys = Object.keys(people);
    var sex = { Female: 0, Male: 0 }, division = {}, station = {}, stationLabel = {}, repeat = 0;
    keys.forEach(function (k) {
      var p = people[k];
      if (sex[p.sex] != null) sex[p.sex]++;
      tally(division, p.division);
      var sk = String(p.station || '').toLowerCase();
      if (sk) { tally(station, sk); stationLabel[sk] = stationLabel[sk] || p.station; }
      if (Object.keys(p.workshops).length > 1) repeat++;
    });

    var sheetsTotal = 0, sheetsDone = 0, finished = 0, ongoing = 0, upcoming = 0;
    var byWorkshop = ws.map(function (w) {
      var phase = phaseOf(w, today);
      if (phase === 'finished') finished++; else if (phase === 'ongoing') ongoing++; else upcoming++;
      var held = workshopDates(w).filter(function (d) { return d < today; });
      var done = accomplishedList(w);
      sheetsTotal += held.length;
      sheetsDone += done.filter(function (d) { return held.indexOf(d) >= 0; }).length;
      var pw = perWorkshop[w.id] || { people: {}, days: 0, female: {}, male: {} };
      return { id: w.id, title: w.title, startDate: w.startDate, endDate: w.endDate, office: w.office || '', phase: phase,
        participants: Object.keys(pw.people).length, personDays: pw.days,
        female: Object.keys(pw.female).length, male: Object.keys(pw.male).length };
    }).sort(function (a, b) { return a.startDate < b.startDate ? -1 : 1; });

    return {
      year: year, years: Object.keys(years).sort().reverse(),
      totals: {
        workshops: ws.length, finished: finished, ongoing: ongoing, upcoming: upcoming,
        participants: keys.length, personDays: rows.length, female: sex.Female, male: sex.Male,
        repeatParticipants: repeat, sheetsDone: sheetsDone, sheetsTotal: sheetsTotal
      },
      byWorkshop: byWorkshop,
      byDivision: ranked(division),
      byStation: ranked(station, stationLabel).slice(0, 10),
      stationCount: Object.keys(station).length,
      byMonth: Object.keys(byMonth).sort().map(function (m) { return { month: m, participants: Object.keys(byMonth[m]).length }; })
    };
  }

  function merge(target, src) {
    for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    return target;
  }

  /**
   * env: { store, now(), uuid(), shortId(), checkPasscode(passcode) -> true | throws }
   * Returns { ok: true, data } or { ok: false, error: { code, field } }.
   */
  function handle(req, env) {
    try {
      req = req || {};
      var action = String(req.action || '');
      var fn = publicActions[action];
      if (!fn && adminActions[action]) {
        env.checkPasscode(String(req.passcode || ''));
        fn = adminActions[action];
      }
      if (!fn) fail('UNKNOWN_ACTION');
      return { ok: true, data: fn(req, env) };
    } catch (e) {
      if (e && e.code) return { ok: false, error: { code: e.code, field: e.field || '' } };
      return { ok: false, error: { code: 'SERVER_ERROR', field: '', detail: String(e && e.message || e) } };
    }
  }

  return {
    handle: handle, workshopDates: workshopDates, nameKey: nameKey, addDays: addDays,
    isValidDate: isValidDate, LIMITS: LIMITS, yesNo: yesNo, DEFAULT_WINDOWS: DEFAULT_WINDOWS, windowAt: windowAt
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = NQMS;
