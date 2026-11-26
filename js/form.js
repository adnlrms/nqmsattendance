/* Attendee sign-in page: load workshop → (returning card | form) → stamp. */
(function () {
  'use strict';
  var U = NQMSUtil, h = U.h;
  var STR = window.NQMS_STRINGS;
  var PROFILE_KEY = 'nqms.profile';
  var PERSON_FIELDS = ['lastName', 'firstName', 'middleInitial', 'sex', 'division', 'station', 'contact'];

  var params = new URLSearchParams(location.search);
  var state = {
    id: params.get('w') || (NQMSApi.isDemo ? 'sample' : ''),
    lang: 'en',
    view: 'loading',
    workshop: null,
    me: null,
    blocked: null,
    draft: {},
    errors: {},
    banner: '',
    busy: false,
    editing: false,
    remember: true,
    consent: false,
    result: null
  };

  function t(key, vars) {
    var s = (STR[state.lang] && STR[state.lang][key]) || STR.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }
  function errText(code) {
    return (STR[state.lang].err[code]) || STR.en.err[code] || STR.en.err.SERVER_ERROR;
  }

  /* ---------- profile on this device ---------- */
  function savedProfile() { return U.store(PROFILE_KEY) || null; }
  function accKey() { return 'nqms.acc.' + state.id; }
  function profileComplete(p) {
    return !!(p && p.lastName && p.firstName && p.sex && p.division && p.station && /^09\d{9}$/.test(p.contact || ''));
  }
  function roomOnForm(w) { return !!(w && w.accommodation && w.roomBy !== 'admin'); }
  function taOnForm(w) { return !!(w && w.taBy !== 'admin'); }
  /** Answers that belong to one workshop (stay, TA) are kept per workshop on this phone. */
  function saveProfile() {
    var d = state.draft, p = {}, w = state.workshop;
    PERSON_FIELDS.forEach(function (f) { p[f] = d[f] || ''; });
    U.store(PROFILE_KEY, p);
    var acc = {};
    if (roomOnForm(w)) { acc.checkIn = d.checkIn; acc.checkOut = d.checkOut; acc.room = d.room || ''; }
    if (taOnForm(w)) acc.ta = d.travelAuthority || '';
    U.store(accKey(), acc);
  }

  /* ---------- static chrome ---------- */
  function applyChrome() {
    U.$all('[data-t]').forEach(function (el) { el.textContent = t(el.getAttribute('data-t')); });
    var note = U.$('#demo-note');
    if (NQMSApi.isDemo) { note.hidden = false; note.textContent = t('demo') + ' '; note.appendChild(h('a', { href: 'admin.html', text: 'Admin demo (passcode: demo)' })); }
    document.title = (state.workshop ? state.workshop.title + ' · ' : '') + t('pageTitle');
  }

  /* ---------- views ---------- */
  function activityHeader() {
    var w = state.workshop;
    var box = h('div', { class: 'activity' },
      h('div', { class: 'activity__label', text: t('activity') }),
      h('h1', { text: w.title }),
      h('p', { class: 'activity__venue', text: w.venue }),
      w.focalPerson ? h('p', { class: 'activity__focal', text: t('focalLine', { name: w.focalPerson, office: w.office }) }) : null
    );
    if (w.dayNumber > 0) {
      box.appendChild(h('span', { class: 'daychip' },
        h('strong', { text: t('dayOf', { n: w.dayNumber, total: w.dayCount }) }),
        h('span', { text: U.fmtWeekday(w.today, state.lang) })
      ));
    }
    return box;
  }

  function stateBlock(iconName, title, body, action) {
    return h('div', { class: 'state' }, U.icon(iconName), h('h2', { text: title }), body ? h('p', { class: 'muted', text: body }) : null, action || null);
  }

  /** What the button does right now, from the open window and this person's record today. */
  function nextAction() {
    var me = state.me || {};
    if (me.timeOut) return 'done';
    if (state.workshop && state.workshop.window === 'out') return 'out';
    return me.timeIn ? 'already' : 'in';
  }

  function whenText(date) {
    var w = state.workshop;
    if (date === w.today) return t('today');
    if (date === NQMS.addDays(w.today, 1)) return t('tomorrow');
    return t('onDate', { date: U.fmtDate(date, state.lang, { weekday: 'long', month: 'long', day: 'numeric' }) });
  }

  function scheduleCard() {
    var sch = state.workshop.schedule, win = state.workshop.window;
    function row(kind, label, a, b) {
      return h('div', { class: 'sched__row' + (win === kind ? ' sched__row--now' : '') },
        h('span', { class: 'sched__label', text: label }),
        h('span', { class: 'sched__time', text: U.fmtTime(a) + ' – ' + U.fmtTime(b) }));
    }
    return h('div', { class: 'sched', role: 'group', 'aria-label': t('scheduleHeading') },
      h('div', { class: 'sched__head', text: t('scheduleHeading') }),
      row('in', t('timeInWindow'), sch.timeInStart, sch.timeInEnd),
      row('out', t('timeOutWindow'), sch.timeOutStart, sch.timeOutEnd));
  }

  function openUntilNote() {
    var w = state.workshop;
    if (!w.window) return null;
    var end = w.window === 'in' ? w.schedule.timeInEnd : w.schedule.timeOutEnd;
    return h('p', { class: 'open-until', text: t(w.window === 'in' ? 'openUntilIn' : 'openUntilOut', { time: U.fmtTime(end) }) });
  }

  function viewReturning() {
    var p = state.draft;
    var act = nextAction();
    var wrap = h('div');
    if (act === 'done') {
      wrap.appendChild(stateBlock('calendar', t('doneTitle'), t('done', { in: U.fmtTime(state.me.timeIn) || '—', out: U.fmtTime(state.me.timeOut) })));
      wrap.appendChild(signNote());
      return wrap;
    }
    if (act === 'already') {
      var sch = state.workshop.schedule;
      wrap.appendChild(stateBlock('calendar', t('alreadyInTitle'), t('alreadyIn', { time: U.fmtTime(state.me.timeIn) })));
      wrap.appendChild(h('p', { class: 'muted center', text: t('comeBackOut', { start: U.fmtTime(sch.timeOutStart), end: U.fmtTime(sch.timeOutEnd) }) }));
      wrap.appendChild(scheduleCard());
      return wrap;
    }
    var card = h('div', { class: 'me' },
      h('div', { class: 'muted small', text: t('signingInAs') }),
      h('div', { class: 'me__name', text: [p.firstName, p.middleInitial ? p.middleInitial + '.' : '', p.lastName].filter(Boolean).join(' ') }),
      h('div', { class: 'me__meta', text: p.station + ' · ' + p.division }),
      submitButton(act)
    );
    wrap.appendChild(banner());
    var until = openUntilNote(); if (until) wrap.appendChild(until);
    wrap.appendChild(card);
    wrap.appendChild(h('button', { type: 'button', class: 'btn btn--ghost', text: t('notYou'), onclick: function () {
      state.editing = true; state.banner = ''; state.me = null; state.consent = false; render();
      var first = U.$('#f-lastName'); if (first) first.focus();
    } }));
    return wrap;
  }

  function banner() {
    return state.banner ? h('div', { class: 'notice notice--err', role: 'alert', text: state.banner }) : document.createTextNode('');
  }

  function submitButton(act) {
    var label = state.busy ? t('saving') : (act === 'out' ? t('timeOut') : t('timeIn'));
    return h('button', { type: 'submit', form: 'signin', class: 'btn btn--clip btn--block btn--big', disabled: state.busy, 'aria-busy': state.busy ? 'true' : null, text: label,
      onclick: state.view === 'returning' && !state.editing ? function (e) { e.preventDefault(); submit(); } : null });
  }

  function field(name, opts) {
    opts = opts || {};
    var id = 'f-' + name;
    var err = state.errors[name];
    var input = h('input', {
      id: id, name: name, type: opts.type || 'text', value: state.draft[name] || '',
      autocomplete: opts.autocomplete || 'off', inputmode: opts.inputmode || null, maxlength: opts.maxlength || null,
      required: opts.required || null, 'aria-invalid': err ? 'true' : null,
      'aria-describedby': (opts.hint ? id + '-hint ' : '') + (err ? id + '-err' : '') || null,
      autocapitalize: opts.autocapitalize || null, min: opts.min || null, max: opts.max || null,
      oninput: function (e) { state.draft[name] = e.target.value; if (state.errors[name]) { delete state.errors[name]; e.target.removeAttribute('aria-invalid'); var m = document.getElementById(id + '-err'); if (m) m.remove(); } }
    });
    return h('div', { class: 'field' + (opts.cls ? ' ' + opts.cls : '') },
      h('label', { for: id }, t(name), opts.required ? h('span', { class: 'req', 'aria-hidden': 'true', text: '*' }) : null),
      input,
      opts.hint ? h('span', { class: 'hint', id: id + '-hint', text: t(opts.hint) }) : null,
      err ? h('span', { class: 'error', id: id + '-err', text: errText(err) }) : null
    );
  }

  /** Required two-choice question (radio buttons styled as big tap targets). */
  function choiceField(name, legendKey, options, hintKey) {
    var err = state.errors[name];
    function opt(o) {
      return h('label', {},
        h('input', { type: 'radio', name: name, value: o[0], checked: state.draft[name] === o[0] ? true : null, required: true,
          'aria-invalid': err ? 'true' : null,
          onchange: function () { state.draft[name] = o[0]; delete state.errors[name]; } }),
        t(o[1]));
    }
    return h('fieldset', { class: 'field', 'aria-describedby': err ? 'f-' + name + '-err' : null },
      h('legend', { class: 'label' }, t(legendKey), h('span', { class: 'req', 'aria-hidden': 'true', text: '*' })),
      h('div', { class: 'choice' }, options.map(opt)),
      hintKey ? h('span', { class: 'hint', text: t(hintKey) }) : null,
      err ? h('span', { class: 'error', id: 'f-' + name + '-err', text: errText(err) }) : null);
  }
  function sexField() { return choiceField('sex', 'sex', [['Female', 'female'], ['Male', 'male']]); }

  function viewForm() {
    var w = state.workshop;
    var act = nextAction();
    var form = h('form', { id: 'signin', novalidate: true, onsubmit: function (e) { e.preventDefault(); submit(); } });
    form.appendChild(banner());
    var until = openUntilNote(); if (until) form.appendChild(until);
    form.appendChild(h('p', { class: 'muted small', text: t('formIntro') }));
    form.appendChild(h('div', { class: 'row row--name' },
      field('lastName', { required: true, autocomplete: 'family-name', autocapitalize: 'words', maxlength: 60 }),
      field('firstName', { required: true, autocomplete: 'given-name', autocapitalize: 'words', maxlength: 60 }),
      field('middleInitial', { cls: 'field--mi', maxlength: 3, autocapitalize: 'characters', autocomplete: 'additional-name' })
    ));
    form.appendChild(sexField());
    form.appendChild(h('div', { class: 'row row--2' },
      field('division', { required: true, maxlength: 80 }),
      field('contact', { required: true, type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', hint: 'contactHint', maxlength: 13 })
    ));
    form.appendChild(field('station', { required: true, hint: 'stationHint', maxlength: 120 }));
    if (taOnForm(w)) form.appendChild(choiceField('travelAuthority', 'travelAuthority', [['Yes', 'yes'], ['No', 'no']], 'travelAuthorityHint'));
    if (w.accommodation && w.roomBy === 'admin') {
      form.appendChild(h('p', { class: 'notice notice--info small', text: t('roomByAdmin') }));
    } else if (w.accommodation) {
      form.appendChild(h('fieldset', { class: 'group' },
        h('legend', { text: t('accommodation') }),
        h('div', { class: 'row row--2' },
          field('checkIn', { type: 'date', required: true }),
          field('checkOut', { type: 'date', required: true })),
        field('room', { hint: 'roomHint', maxlength: 20 })
      ));
    }
    var consentErr = state.errors.consent;
    form.appendChild(h('div', { class: 'consent' },
      h('p', { class: 'consent__text', text: t('consentText') }),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', id: 'f-consent', checked: state.consent ? true : null, 'aria-invalid': consentErr ? 'true' : null,
          onchange: function (e) { state.consent = e.target.checked; delete state.errors.consent; } }),
        h('span', {}, t('consent'), ' ', h('a', { href: 'privacy.html', target: '_blank', rel: 'noopener', text: t('privacyLink') }))),
      consentErr ? h('p', { class: 'error field', text: errText(consentErr) }) : null,
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: state.remember ? true : null, onchange: function (e) { state.remember = e.target.checked; } }),
        h('span', { class: 'small', text: t('remember') }))
    ));
    form.appendChild(submitButton(act === 'out' ? 'out' : 'in'));
    return form;
  }

  function signNote() {
    return h('div', { class: 'sign-note' }, U.icon('pen'), h('span', { text: t('signNote') }));
  }

  function viewDone() {
    var r = state.result, w = state.workshop, p = state.draft;
    var wrap = h('div', { class: 'stamp-wrap' });
    var name = h('div', { class: 'done-name', text: [p.firstName, p.middleInitial ? p.middleInitial + '.' : '', p.lastName].filter(Boolean).join(' ') });
    if (r.result === 'time_in' || r.result === 'time_out') {
      var out = r.result === 'time_out';
      wrap.appendChild(h('div', { class: 'stamp' + (out ? ' stamp--out' : ''), role: 'img',
        'aria-label': (out ? t('stampOut') : t('stampIn')) + ' ' + U.fmtTime(out ? r.timeOut : r.timeIn) },
        h('div', { class: 'stamp__word', text: out ? t('stampOut') : t('stampIn') }),
        h('div', { class: 'stamp__time', text: U.fmtTime(out ? r.timeOut : r.timeIn) }),
        h('div', { class: 'stamp__date', text: (w.dayNumber ? t('dayOf', { n: w.dayNumber, total: w.dayCount }) + ' · ' : '') + U.fmtDate(r.date, state.lang, { month: 'short', day: 'numeric', year: 'numeric' }) })
      ));
      wrap.appendChild(name);
      var sch = w.schedule;
      var msg = !out ? t('afterIn') + ' ' + t('comeBackOut', { start: U.fmtTime(sch.timeOutStart), end: U.fmtTime(sch.timeOutEnd) })
        : (w.dayNumber < w.dayCount ? t('afterOutMore', { n: w.dayNumber + 1 }) : t('afterOutLast'));
      if (r.missedIn) wrap.appendChild(h('div', { class: 'notice notice--warn', role: 'status', text: t('missedIn') }));
      wrap.appendChild(h('p', { class: 'muted', text: msg }));
    } else if (r.result === 'already_in') {
      wrap.appendChild(stateBlock('calendar', t('alreadyInTitle'), t('alreadyIn', { time: U.fmtTime(r.timeIn) })));
      wrap.appendChild(h('p', { class: 'muted', text: t('comeBackOut', { start: U.fmtTime(w.schedule.timeOutStart), end: U.fmtTime(w.schedule.timeOutEnd) }) }));
    } else {
      wrap.appendChild(stateBlock('calendar', t('doneTitle'), t('done', { in: U.fmtTime(r.timeIn) || '—', out: U.fmtTime(r.timeOut) })));
    }
    wrap.appendChild(signNote());
    return wrap;
  }

  function render() {
    applyChrome();
    var app = U.$('#app');
    app.textContent = '';
    if (state.view === 'loading') {
      // Second visit onward: show the workshop name right away while the server checks the time window.
      var seen = state.id ? U.store('nqms.ws.' + state.id) : null;
      if (seen && seen.title) {
        app.appendChild(h('div', { class: 'activity' }, h('div', { class: 'activity__label', text: t('activity') }),
          h('h1', { text: seen.title }), h('p', { class: 'activity__venue', text: seen.venue || '' })));
      } else app.appendChild(h('div', { class: 'skel skel--h' }));
      app.appendChild(h('div', { class: 'skel' })); app.appendChild(h('div', { class: 'skel' }));
      app.appendChild(h('p', { class: 'sr-only', text: t('loading') }));
      return;
    }
    if (state.view === 'blocked') {
      var b = state.blocked;
      if (state.workshop) app.appendChild(activityHeader());
      app.appendChild(stateBlock(b.icon, b.title, b.body, b.retry ? h('button', { class: 'btn', type: 'button', text: t('retry'), onclick: load }) : null));
      if (state.workshop && state.workshop.schedule && (state.blockCode === 'OUTSIDE_WINDOW' || state.blockCode === 'NOT_STARTED')) {
        app.appendChild(scheduleCard());
        if (state.blockCode === 'OUTSIDE_WINDOW') app.appendChild(h('p', { class: 'muted small center', text: t('autoOpen') }));
      }
      return;
    }
    app.appendChild(activityHeader());
    if (state.view === 'done') app.appendChild(viewDone());
    else if (state.view === 'returning' && !state.editing) app.appendChild(viewReturning());
    else app.appendChild(viewForm());
  }

  /* ---------- data ---------- */
  function block(code) {
    var w = state.workshop;
    var map = {
      NO_LINK: { icon: 'alert', title: t('noLinkTitle'), body: t('noLinkBody') },
      WORKSHOP_NOT_FOUND: { icon: 'alert', title: t('notFoundTitle'), body: t('notFoundBody') },
      CLOSED: { icon: 'lock', title: t('closedTitle'), body: t('closedBody') },
      NOT_STARTED: { icon: 'calendar', title: t('notStartedTitle'), body: w ? t('notStartedBody', { date: U.fmtDate(w.startDate, state.lang) }) : '' },
      ENDED: { icon: 'calendar', title: t('endedTitle'), body: w ? t('endedBody', { date: U.fmtDate(w.endDate, state.lang) }) : '' },
      OUTSIDE_WINDOW: { icon: 'clock', title: t('outsideTitle'), body: w && w.next ? (w.next.kind === 'out' && w.next.date === w.today
        ? t('nextOut', { time: U.fmtTime(w.next.start) })
        : t(w.next.kind === 'out' ? 'alreadyInNext' : 'nextIn', { when: whenText(w.next.date), time: U.fmtTime(w.next.start) })) : '' }
    };
    state.blockCode = code;
    state.blocked = map[code] || { icon: 'alert', title: t('loadFailTitle'), body: errText(code), retry: true };
    state.view = 'blocked';
  }

  function load() {
    if (!state.id) { block('NO_LINK'); render(); return; }
    state.view = 'loading'; render();
    var p = savedProfile();
    var q = { id: state.id };
    if (profileComplete(p)) { q.lastName = p.lastName; q.firstName = p.firstName; q.contact = p.contact; }
    NQMSApi.call('workshop', q).then(function (res) {
      if (!res.ok) { state.workshop = null; block(res.error.code); render(); return; }
      var w = res.data;
      state.workshop = w;
      U.store('nqms.ws.' + w.id, { title: w.title, venue: w.venue });
      U.applyTheme(w.theme, 'nqms.theme.form.' + w.id);
      state.me = w.me || null;
      if (!w.open) { block(w.reason); render(); return; }
      var draft = { division: w.defaultDivision || '' };
      if (p) PERSON_FIELDS.forEach(function (f) { if (p[f]) draft[f] = p[f]; });
      var acc = U.store(accKey()) || {};
      if (roomOnForm(w)) {
        draft.checkIn = acc.checkIn || w.startDate;
        draft.checkOut = acc.checkOut || w.endDate;
        draft.room = acc.room || '';
      }
      if (taOnForm(w) && acc.ta) draft.travelAuthority = acc.ta;
      state.draft = draft;
      var ready = profileComplete(p) && (!roomOnForm(w) || !!acc.checkIn) && (!taOnForm(w) || !!acc.ta);
      state.consent = !!ready;
      state.view = ready ? 'returning' : 'form';
      render();
    });
  }

  function localCheck() {
    var d = state.draft, e = {};
    ['lastName', 'firstName', 'division', 'station', 'contact'].forEach(function (f) { if (!String(d[f] || '').trim()) e[f] = 'REQUIRED'; });
    if (!d.sex) e.sex = 'REQUIRED';
    var c = String(d.contact || '').replace(/[\s-]/g, '').replace(/^\+63/, '0');
    if (c && !/^09\d{9}$/.test(c)) e.contact = 'INVALID_CONTACT';
    if (state.workshop.accommodation && state.workshop.roomBy !== 'admin') {
      if (!d.checkIn) e.checkIn = 'REQUIRED';
      if (!d.checkOut) e.checkOut = 'REQUIRED';
      if (d.checkIn && d.checkOut && d.checkOut < d.checkIn) e.checkOut = 'CHECKOUT_BEFORE_CHECKIN';
    }
    if (taOnForm(state.workshop) && !d.travelAuthority) e.travelAuthority = 'REQUIRED';
    if (!state.consent) e.consent = 'CONSENT_REQUIRED';
    return e;
  }

  function focusFirstError() {
    var first = U.$('[aria-invalid="true"]') || U.$('input[name="sex"]');
    if (first) first.focus();
  }

  function submit() {
    if (state.busy) return;
    var errs = localCheck();
    if (Object.keys(errs).length) {
      state.errors = errs; state.banner = t('fixErrors');
      if (state.view === 'returning') state.editing = true;
      render(); focusFirstError(); return;
    }
    state.busy = true; state.banner = ''; render();
    var person = {};
    PERSON_FIELDS.concat(['checkIn', 'checkOut', 'room', 'travelAuthority']).forEach(function (f) { person[f] = state.draft[f] || ''; });
    NQMSApi.call('submit', { workshopId: state.id, consent: true, person: person }).then(function (res) {
      state.busy = false;
      if (!res.ok) {
        var code = res.error.code;
        if (res.error.field) {
          state.errors = {}; state.errors[res.error.field] = code;
          state.banner = t('fixErrors'); state.editing = true;
          render(); focusFirstError(); return;
        }
        if (code === 'OUTSIDE_WINDOW') { load(); return; }
        if (['CLOSED', 'NOT_STARTED', 'ENDED', 'WORKSHOP_NOT_FOUND'].indexOf(code) >= 0) { block(code); render(); return; }
        state.banner = errText(code); render();
        var bn = U.$('.notice--err'); if (bn) bn.scrollIntoView({ block: 'center' });
        return;
      }
      if (state.remember) saveProfile(); else { U.store(PROFILE_KEY, null); U.store(accKey(), null); }
      state.result = res.data;
      state.me = { timeIn: res.data.timeIn || '', timeOut: res.data.timeOut || '' };
      state.view = 'done'; state.editing = false; state.errors = {};
      render();
      U.$('#app').scrollIntoView({ block: 'start' });
    });
  }

  /* ---------- boot ---------- */
  window.addEventListener('online', function () { if (state.banner) { state.banner = ''; render(); } });
  // While waiting for a sign-in window, check again every minute (and when the phone is woken up).
  function recheck() { if (state.view === 'blocked' && state.blockCode === 'OUTSIDE_WINDOW' && !document.hidden) load(); }
  setInterval(recheck, 60000);
  document.addEventListener('visibilitychange', recheck);
  load();
})();
