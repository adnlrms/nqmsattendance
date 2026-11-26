/* Admin console: workshops, share link/QR, daily roster, attendance sheet downloads.
   Calendar/history and analytics views live in admin-views.js and use window.NQMSAdmin. */
(function () {
  'use strict';
  var U = NQMSUtil, h = U.h, $ = U.$;
  var cfg = window.NQMS_CONFIG || {};
  var PASS_KEY = 'nqms.admin.pass';
  var TEMPLATES = {
    false: 'templates/attendance-no-accommodation.docx',
    true: 'templates/attendance-with-accommodation.docx'
  };

  var state = {
    pass: sessionGet(PASS_KEY),
    workshops: [],
    current: null,       // workshop object (with dates)
    rows: [],            // all attendance rows of the current workshop
    day: '',
    filter: '',
    sort: 'name',
    blankRows: 5,
    editing: null,       // entry being edited
    page: 1              // roster page (20 attendees per page)
  };
  var PAGE_SIZE = 20;

  var MESSAGES = {
    BAD_PASSCODE: 'That passcode is not correct.',
    LOCKED: 'Too many wrong tries. Wait 10 minutes, then try again.',
    REQUIRED: 'This is required.',
    TOO_LONG: 'This is too long.',
    INVALID: 'Please choose one.',
    INVALID_DATE: 'Enter a valid date.',
    INVALID_TIME: 'Enter a valid time.',
    WINDOW_ORDER: "The end time must be later than the start time.",
    WINDOWS_OVERLAP: 'Time out must start after time in ends.',
    END_BEFORE_START: "The last day can't be before the first day.",
    TOO_MANY_DAYS: 'A workshop can run for up to 31 days.',
    INVALID_CONTACT: 'Contact number should be 11 digits, starting with 09.',
    CHECKOUT_BEFORE_CHECKIN: "Check-out can't be before check-in.",
    CONFIRM_REQUIRED: 'Type DELETE to confirm.',
    TIMEOUT_BEFORE_TIMEIN: "Time out can't be earlier than time in.",
    DATE_OUTSIDE_WORKSHOP: 'That date is outside the workshop days.',
    DUPLICATE: "This person is already on this day's list. Edit their row instead.",
    ENTRY_NOT_FOUND: 'That row was already removed. The list has been refreshed.',
    WORKSHOP_NOT_FOUND: 'That workshop no longer exists. The list has been refreshed.',
    NETWORK: "Couldn't reach the server. Check the connection and try again.",
    OFFLINE: "You're offline. Reconnect and try again.",
    BUSY: 'The system is busy with sign-ins. Try again in a few seconds.',
    SERVER_ERROR: 'Something went wrong on the server. Try again; if it repeats, check the Apps Script executions log.',
    TEMPLATE: "Couldn't build the attendance sheet. Reload the page and try again."
  };
  function msg(code) { return MESSAGES[code] || MESSAGES.SERVER_ERROR; }

  function sessionGet(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function sessionSet(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) { /* private mode */ } }

  var pending = 0;
  function busyBar(delta) {
    pending = Math.max(0, pending + delta);
    document.body.classList.toggle('is-busy', pending > 0);
  }
  function api(action, payload) {
    busyBar(1);
    return NQMSApi.call(action, Object.assign({ passcode: state.pass }, payload || {})).then(function (res) {
      busyBar(-1);
      if (!res.ok && (res.error.code === 'BAD_PASSCODE' || res.error.code === 'LOCKED') && action !== 'login') {
        signOut(msg(res.error.code));
      }
      return res;
    });
  }

  function showError(boxId, text) {
    var box = document.getElementById(boxId);
    box.textContent = '';
    if (text) box.appendChild(h('div', { class: 'notice notice--err', role: 'alert', text: text }));
  }

  function markField(id, code) {
    var el = document.getElementById(id);
    if (!el) return false;
    el.setAttribute('aria-invalid', 'true');
    var wrap = el.closest('.field') || el.parentNode;
    var old = wrap.querySelector('.error'); if (old) old.remove();
    wrap.appendChild(h('span', { class: 'error', text: msg(code) }));
    el.focus();
    return true;
  }
  function clearMarks(form) {
    U.$all('[aria-invalid]', form).forEach(function (e) { e.removeAttribute('aria-invalid'); });
    U.$all('.error', form).forEach(function (e) { e.remove(); });
  }

  /* ---------------- login ---------------- */
  function showLogin(message) {
    $('#admin-view').hidden = true; $('#signout').hidden = true; $('#login-view').hidden = false;
    showError('login-error', message || '');
    $('#passcode').value = '';
    $('#passcode').focus();
  }
  function signOut(message) { state.pass = ''; sessionSet(PASS_KEY, ''); $('#topnav').hidden = true; showLogin(message); }

  $('#login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var pass = $('#passcode').value.trim();
    if (!pass) { showError('login-error', 'Enter the passcode.'); return; }
    var btn = $('#login-btn'); btn.disabled = true; btn.textContent = 'Checking…';
    // One request signs in and brings the workshops plus the last-opened workshop's list.
    NQMSApi.call('bootstrap', { passcode: pass, include: sessionGet('nqms.admin.ws') }).then(function (res) {
      btn.disabled = false; btn.textContent = 'Sign in';
      if (!res.ok) { showError('login-error', msg(res.error.code)); return; }
      state.pass = pass; sessionSet(PASS_KEY, pass);
      enterAdmin(res.data);
    });
  });
  $('#signout').addEventListener('click', function () { signOut(''); });

  function enterAdmin(data) {
    $('#login-view').hidden = true; $('#admin-view').hidden = false; $('#signout').hidden = false; $('#topnav').hidden = false;
    applyBootstrap(data);
    route();
  }

  /* ---------------- sections (#workshops, #calendar, #analytics) ---------------- */
  var VIEWS = ['workshops', 'calendar', 'analytics', 'lrito'];
  function route() {
    if ($('#admin-view').hidden) return;
    var v = (location.hash || '').slice(1);
    if (VIEWS.indexOf(v) < 0) v = 'workshops';
    VIEWS.forEach(function (name) { $('#view-' + name).hidden = name !== v; });
    U.$all('#topnav a').forEach(function (a) { a.setAttribute('aria-current', a.getAttribute('data-view') === v ? 'page' : 'false'); });
    if (v === 'lrito') { if (window.NQMSLrito) window.NQMSLrito.show(); }
    else if (v !== 'workshops' && window.NQMSAdminViews) window.NQMSAdminViews.show(v);
  }
  window.addEventListener('hashchange', route);
  function showWorkshop(id, day) {
    if (location.hash !== '#workshops') location.hash = 'workshops';
    if (day) state.day = day;
    var keepDay = day;
    return openWorkshop(id).then(function () { if (keepDay && state.current && state.current.dates.indexOf(keepDay) >= 0) { state.day = keepDay; renderDetail(); } window.scrollTo(0, 0); });
  }

  /* ---------------- workshops ---------------- */
  /** Workshops + the selected workshop's rows in one request. */
  function loadWorkshops(selectId) {
    var id = selectId || (state.current && state.current.id) || sessionGet('nqms.admin.ws');
    return api('bootstrap', { include: id }).then(function (res) {
      if (!res.ok) { U.toast(msg(res.error.code), true); return; }
      applyBootstrap(res.data);
    });
  }

  function applyBootstrap(data) {
    state.workshops = data.workshops;
    var cur = data.current;
    if (!cur) { state.current = null; state.rows = []; renderList(); renderEmptyDetail(); return; }
    showRows(cur.workshop, cur.rows);
  }

  /** Puts a workshop and its rows on screen (used after every load and every change). */
  function showRows(workshop, rows) {
    var changed = !state.current || state.current.id !== workshop.id;
    sessionSet('nqms.admin.ws', workshop.id);
    var listed = state.workshops.filter(function (x) { return x.id === workshop.id; })[0];
    var counts = {};
    rows.forEach(function (r) { counts[r.date] = (counts[r.date] || 0) + 1; });
    workshop = Object.assign({}, listed || {}, workshop, { counts: counts });
    state.workshops = state.workshops.map(function (x) { return x.id === workshop.id ? workshop : x; });
    if (!listed) state.workshops.unshift(workshop);
    state.current = workshop;
    state.rows = rows;
    if (changed || state.current.dates.indexOf(state.day) < 0) {
      var today = NQMSApi.manilaNow().date;
      state.day = state.current.dates.indexOf(today) >= 0 ? today : state.current.dates[0];
      state.filter = ''; state.page = 1;
    }
    renderList();
    renderDetail();
  }

  function totalCount(w) {
    return Object.keys(w.counts || {}).reduce(function (a, k) { return a + w.counts[k]; }, 0);
  }

  function renderList() {
    var ul = $('#ws-list'); ul.textContent = '';
    if (!state.workshops.length) {
      ul.appendChild(h('li', { class: 'muted small', text: 'No workshops yet.' }));
      return;
    }
    var groups = [['ongoing', 'Happening now'], ['upcoming', 'Upcoming'], ['finished', 'Finished']];
    groups.forEach(function (g) {
      var items = state.workshops.filter(function (w) { return w.phase === g[0]; });
      if (!items.length) return;
      ul.appendChild(h('li', { class: 'ws-group', text: g[1] }));
      items.forEach(function (w) { ul.appendChild(listItem(w)); });
    });
  }

  function sheetsBadge(w) {
    var held = w.dates.filter(function (d) { return d < NQMSApi.manilaNow().date; }).length;
    if (!held) return null;
    var done = (w.accomplished || []).length;
    return h('span', { class: 'tag ' + (done >= held ? 'tag--done' : 'tag--pending'), text: done + '/' + held + ' sheets accomplished' });
  }

  function listItem(w) {
      return (h('li', {},
        h('button', { type: 'button', class: 'ws-item', 'aria-current': state.current && state.current.id === w.id ? 'true' : null,
          onclick: function () { openWorkshop(w.id); } },
          h('span', { class: 'ws-item__title', text: w.title }),
          h('span', { class: 'ws-item__meta', text: U.fmtRange(w.startDate, w.endDate) + ' · ' + totalCount(w) + ' sign-ins ' }),
          w.status === 'closed' && w.phase !== 'finished' ? h('span', { class: 'tag tag--closed', text: 'Closed' }) : null,
          w.accommodation ? h('span', { class: 'tag tag--acc', text: 'Accommodation' }) : null,
          sheetsBadge(w)
        )));
  }

  function renderEmptyDetail() {
    var d = $('#detail'); d.textContent = '';
    d.appendChild(h('div', { class: 'panel state' }, U.icon('calendar'),
      h('h2', { text: 'Create your first workshop' }),
      h('p', { class: 'muted', text: 'Add the activity title, venue and dates, and choose with or without accommodation. You will get a link and QR code for attendees.' }),
      h('button', { type: 'button', class: 'btn btn--primary', text: 'New workshop', onclick: function () { openWorkshopDialog(null); } })));
  }

  function openWorkshop(id) {
    var d = $('#detail');
    d.textContent = '';
    d.appendChild(h('div', { class: 'panel' }, h('div', { class: 'skel skel--h' }), h('div', { class: 'skel' }), h('div', { class: 'skel' })));
    return api('listAttendance', { workshopId: id }).then(function (res) {
      if (!res.ok) {
        if (res.error.code === 'WORKSHOP_NOT_FOUND') { state.current = null; loadWorkshops(); }
        U.toast(msg(res.error.code), true); return;
      }
      showRows(res.data.workshop, res.data.rows);
    });
  }

  function forEveryone(w) {
    var parts = [];
    if (w.accommodation && w.roomBy === 'admin') {
      parts.push('Room: ' + (w.allRoom || 'not set'));
      if (w.allCheckIn || w.allCheckOut) parts.push('Stay: ' + U.fmtShortDate(w.allCheckIn) + ' – ' + U.fmtShortDate(w.allCheckOut));
    }
    if (w.taBy === 'admin') parts.push('Travel Authority: ' + (w.allTA || 'not set'));
    if (!parts.length) return null;
    return h('p', { class: 'small for-all-line' }, h('strong', { text: 'For everyone (set by admin): ' }), parts.join(' · '), ' ',
      h('button', { type: 'button', class: 'btn btn--ghost btn--sm', text: 'Change', onclick: function () { openWorkshopDialog(w); } }));
  }

  /* ---------------- delete workshop ---------------- */
  var delDialog = $('#del-dialog');
  function openDeleteDialog(w) {
    var n = state.rows.length;
    $('#del-what').textContent = 'Delete “' + w.title + '” (' + U.fmtRange(w.startDate, w.endDate) + ') and its ' + n + ' sign-in' + (n === 1 ? '' : 's') + '?';
    $('#del-confirm').value = ''; $('#del-btn').disabled = true; showError('del-error', '');
    delDialog.dataset.id = w.id;
    delDialog.showModal();
    $('#del-confirm').focus();
  }
  $('#del-confirm').addEventListener('input', function (e) { $('#del-btn').disabled = e.target.value.trim().toUpperCase() !== 'DELETE'; });
  $('#del-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('#del-confirm').value.trim().toUpperCase() !== 'DELETE') return;
    var id = delDialog.dataset.id, btn = $('#del-btn');
    btn.disabled = true; btn.textContent = 'Deleting…';
    api('deleteWorkshop', { id: id, confirm: 'DELETE' }).then(function (res) {
      btn.textContent = 'Delete workshop';
      if (!res.ok) { btn.disabled = false; showError('del-error', msg(res.error.code)); return; }
      delDialog.close();
      U.toast('Workshop deleted' + (res.data.rows ? ' with ' + res.data.rows + ' sign-ins.' : '.'));
      state.current = null; sessionSet('nqms.admin.ws', '');
      loadWorkshops('');
    });
  });

  function windowNow(w) {
    var now = NQMSApi.manilaNow();
    if (w.status === 'closed' || w.dates.indexOf(now.date) < 0) return null;
    var win = NQMS.windowAt(w, now.time);
    return h('span', { class: 'tag ' + (win ? 'tag--done' : 'tag--pending'), text: win === 'in' ? 'Time-in open now' : win === 'out' ? 'Time-out open now' : 'Form closed right now' });
  }

  function formLink(w) {
    var base = cfg.FORM_URL || new URL('index.html', location.href.split('#')[0].split('?')[0]).href;
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'w=' + encodeURIComponent(w.id);
  }

  /* ---------------- QR ---------------- */
  function makeQr(text) {
    var qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr;
  }
  function qrSvg(text) {
    var qr = makeQr(text), n = qr.getModuleCount(), m = 4;
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + (n + 2 * m) + ' ' + (n + 2 * m));
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'QR code for the sign-in form');
    svg.setAttribute('shape-rendering', 'crispEdges');
    var bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', n + 2 * m); bg.setAttribute('height', n + 2 * m); bg.setAttribute('fill', '#fff');
    svg.appendChild(bg);
    var d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', '#000');
    svg.appendChild(path);
    return svg;
  }
  function downloadQrPng(w) {
    var qr = makeQr(formLink(w)), n = qr.getModuleCount(), m = 4, scale = 16;
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = (n + 2 * m) * scale;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + m) * scale, (r + m) * scale, scale, scale);
    canvas.toBlob(function (blob) { saveBlob(blob, 'QR_' + slug(w.title) + '.png'); }, 'image/png');
  }
  function printPoster(w) {
    var p = $('#poster'); p.textContent = '';
    p.appendChild(h('img', { class: 'p-logo', src: 'assets/logo.png', alt: 'LRMS-NQMS Daily Attendance' }));
    p.appendChild(h('h1', { text: w.title }));
    p.appendChild(h('p', { class: 'p-venue', text: w.venue + ' · ' + U.fmtRange(w.startDate, w.endDate) }));
    var box = h('div', { class: 'p-qr' }); box.appendChild(qrSvg(formLink(w))); p.appendChild(box);
    p.appendChild(h('p', { class: 'p-cta', text: 'Scan to sign the daily attendance' }));
    p.appendChild(h('p', { class: 'p-cta2', text: 'I-scan para mag-time in at time out · Scan again before you leave to time out' }));
    p.appendChild(h('p', { class: 'p-link', text: formLink(w) }));
    document.body.classList.add('printing-poster');
    var done = function () { document.body.classList.remove('printing-poster'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1000);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = h('textarea', { readonly: true }); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); } finally { ta.remove(); }
    });
  }

  /* ---------------- detail ---------------- */
  function rowsForDay() {
    var f = state.filter.trim().toLowerCase();
    return state.rows.filter(function (r) {
      if (r.date !== state.day) return false;
      if (!f) return true;
      return (r.lastName + ' ' + r.firstName + ' ' + r.station + ' ' + r.contact).toLowerCase().indexOf(f) >= 0;
    }).sort(sorter());
  }
  function sorter() {
    if (state.sort === 'arrival') return function (a, b) { return (a.timeIn || '99:99').localeCompare(b.timeIn || '99:99') || a.createdAt.localeCompare(b.createdAt); };
    return function (a, b) { return U.fullName(a).localeCompare(U.fullName(b), 'en', { sensitivity: 'base' }); };
  }
  function countFor(date) { return state.rows.filter(function (r) { return r.date === date; }).length; }

  function renderDetail() {
    var w = state.current, d = $('#detail');
    d.textContent = '';

    // header
    var head = h('div', { class: 'panel' },
      h('div', { class: 'panel__head' },
        h('div', {},
          h('h1', { text: w.title }),
          h('p', { class: 'muted', text: w.venue + ' · ' + U.fmtRange(w.startDate, w.endDate) }),
          h('p', { class: 'small' }, 'Focal person: ', h('strong', { text: w.focalPerson || '—' }), ' · ', w.office || ''),
          h('p', { class: 'small' }, 'Form open: time in ', h('strong', { text: U.fmtTime(w.timeInStart) + '–' + U.fmtTime(w.timeInEnd) }),
            ' · time out ', h('strong', { text: U.fmtTime(w.timeOutStart) + '–' + U.fmtTime(w.timeOutEnd) }), windowNow(w)),
          forEveryone(w),
          h('span', { class: 'tag tag--acc', text: w.accommodation ? 'With accommodation' : 'Without accommodation' }), ' ',
          w.status === 'closed' ? h('span', { class: 'tag tag--closed', text: 'Sign-in closed' }) : null),
        h('div', { class: 'toolbar' },
          h('button', { type: 'button', class: 'btn btn--sm', onclick: function () { openWorkshopDialog(w); } }, U.icon('edit'), 'Edit'),
          h('button', { type: 'button', class: 'btn btn--sm', onclick: toggleStatus, text: w.status === 'closed' ? 'Reopen sign-in' : 'Close sign-in' }),
          h('button', { type: 'button', class: 'btn btn--sm btn--danger', onclick: function () { openDeleteDialog(w); }, text: 'Delete' })))
    );
    d.appendChild(head);

    // share
    var link = formLink(w);
    var qrBox = h('div', { class: 'qr-box' }); qrBox.appendChild(qrSvg(link));
    var linkInput = h('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Sign-in link', onfocus: function (e) { e.target.select(); } });
    d.appendChild(h('div', { class: 'panel' },
      h('h2', { text: 'Share the sign-in form' }),
      h('div', { class: 'share' }, qrBox,
        h('div', {},
          h('p', { class: 'muted small', text: 'Print the poster for the registration table, or send the link in the group chat. Attendees scan once to time in and again before leaving to time out.' }),
          h('div', { class: 'linkrow field' }, linkInput,
            h('button', { type: 'button', class: 'btn btn--sm', onclick: function () {
              copyText(link).then(function () { U.toast('Link copied.'); }, function () { linkInput.select(); U.toast('Press Ctrl+C to copy the selected link.'); });
            } }, U.icon('copy'), 'Copy')),
          h('div', { class: 'toolbar' },
            h('button', { type: 'button', class: 'btn btn--sm', onclick: function () { printPoster(w); } }, U.icon('printer'), 'Print QR poster'),
            h('button', { type: 'button', class: 'btn btn--sm', onclick: function () { downloadQrPng(w); } }, U.icon('download'), 'QR image (PNG)'),
            h('a', { class: 'btn btn--sm', href: link, target: '_blank', rel: 'noopener', text: 'Open form' }))))
    ));

    // roster
    var tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Workshop days' });
    w.dates.forEach(function (date, i) {
      tabs.appendChild(h('button', { type: 'button', role: 'tab', class: 'tab', id: 'tab-' + date, 'aria-selected': String(date === state.day),
        'aria-controls': 'roster-panel', tabindex: date === state.day ? '0' : '-1',
        onclick: function () { state.day = date; state.page = 1; renderDetail(); var tb = document.getElementById('tab-' + date); if (tb) tb.focus(); },
        onkeydown: function (e) {
          var k = e.key, idx = w.dates.indexOf(state.day);
          if (k === 'ArrowRight' || k === 'ArrowLeft') {
            e.preventDefault();
            state.day = w.dates[(idx + (k === 'ArrowRight' ? 1 : -1) + w.dates.length) % w.dates.length]; state.page = 1;
            renderDetail(); document.getElementById('tab-' + state.day).focus();
          }
        } },
        (w.accomplished || []).indexOf(date) >= 0 ? h('span', { class: 'tick', 'aria-label': 'Sheet accomplished', text: '✓ ' }) : null,
        'Day ' + (i + 1) + ' · ' + U.fmtDate(date, 'en', { month: 'short', day: 'numeric' }),
        h('span', { class: 'count', text: '(' + countFor(date) + ')' })));
    });

    var dayIdx = w.dates.indexOf(state.day) + 1;
    var list = rowsForDay();
    var panel = h('div', { class: 'panel', id: 'roster-panel', role: 'tabpanel', 'aria-labelledby': 'tab-' + state.day });
    panel.appendChild(h('div', { class: 'panel__head' },
      h('h2', { text: 'Day ' + dayIdx + ' attendance · ' + U.fmtWeekday(state.day, 'en') }),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn btn--sm', onclick: function () { openWorkshop(w.id).then(function () { U.toast('List updated.'); }); } }, U.icon('refresh'), 'Refresh'),
        h('button', { type: 'button', class: 'btn btn--sm btn--primary', onclick: function () { openEntryDialog(null); } }, U.icon('plus'), 'Add walk-in'))));
    var search = h('input', { type: 'search', placeholder: 'Search name, school or number', 'aria-label': 'Search attendees', value: state.filter,
      oninput: function (e) { state.filter = e.target.value; state.page = 1; renderTable(panel); } });
    panel.appendChild(h('div', { class: 'field' }, search));
    panel.appendChild(h('div', { id: 'table-slot' }));
    renderTable(panel);

    // downloads
    var sortSel = h('select', { id: 'dl-sort', onchange: function (e) { state.sort = e.target.value; state.page = 1; renderTable(panel); } },
      h('option', { value: 'name', selected: state.sort === 'name' ? true : null, text: 'Alphabetical (last name)' }),
      h('option', { value: 'arrival', selected: state.sort === 'arrival' ? true : null, text: 'Order of arrival' }));
    var blank = h('input', { type: 'number', id: 'dl-blank', min: '0', max: '50', value: String(state.blankRows), inputmode: 'numeric',
      onchange: function (e) { state.blankRows = Math.max(0, Math.min(50, parseInt(e.target.value, 10) || 0)); e.target.value = state.blankRows; } });
    panel.appendChild(h('div', { class: 'download' },
      h('div', { class: 'field' }, h('label', { for: 'dl-sort', text: 'Order of names' }), sortSel),
      h('div', { class: 'field' }, h('label', { for: 'dl-blank', text: 'Extra blank rows' }), blank),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn btn--primary', id: 'dl-day', onclick: function (e) { downloadDay(state.day, e.currentTarget); } }, U.icon('download'), 'Download Day ' + dayIdx + ' sheet (.docx)'),
        w.dates.length > 1 ? h('button', { type: 'button', class: 'btn', id: 'dl-all', onclick: function (e) { downloadAll(e.currentTarget); } }, U.icon('download'), 'All ' + w.dates.length + ' days (.zip)') : null)));
    panel.appendChild(h('p', { class: 'muted small', text: 'Signature columns are left blank for signing on the printed sheet.' }));
    var isDone = (w.accomplished || []).indexOf(state.day) >= 0;
    panel.appendChild(h('div', { class: 'accomplish' + (isDone ? ' accomplish--done' : '') },
      h('div', {},
        h('strong', { text: isDone ? 'Day ' + dayIdx + ' sheet accomplished' : 'Day ' + dayIdx + ' sheet not yet accomplished' }),
        h('span', { class: 'small muted', text: isDone ? 'Signed by attendees and filed. It shows as done in the calendar.' : 'Mark it once the printed sheet is signed and filed.' })),
      h('button', { type: 'button', class: 'btn btn--sm' + (isDone ? '' : ' btn--primary'), id: 'mark-done',
        text: isDone ? 'Undo' : 'Mark as accomplished', onclick: function () { markDone(state.day, !isDone); } })));

    d.appendChild(tabs);
    d.appendChild(panel);
  }

  function renderTable(panel) {
    var slot = panel.querySelector('#table-slot'); slot.textContent = '';
    var w = state.current, list = rowsForDay();
    if (!list.length) {
      slot.appendChild(h('div', { class: 'table-wrap' }, h('p', { class: 'empty-roster', text:
        state.filter ? 'No one matches “' + state.filter + '”.' : 'No sign-ins for this day yet. Attendees appear here as they scan the QR code.' })));
      return;
    }
    var head = h('tr', {}, h('th', { text: '#' }), h('th', { text: 'Name' }), h('th', { text: 'Sex' }), h('th', { text: 'Contact' }),
      h('th', { text: 'Time in' }), h('th', { text: 'Time out' }),
      w.accommodation ? h('th', { text: 'Room' }) : null, w.accommodation ? h('th', { text: 'Stay' }) : null,
      h('th', { text: 'TA' }), h('th', {}, h('span', { class: 'sr-only', text: 'Actions' })));
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    var offset = (state.page - 1) * PAGE_SIZE;
    var body = h('tbody');
    list.slice(offset, offset + PAGE_SIZE).forEach(function (r, j) {
      var i = offset + j;
      body.appendChild(h('tr', {},
        h('td', { class: 'num', text: String(i + 1) }),
        h('td', { class: 'name-cell' }, U.fullName(r), h('span', { class: 'sub', text: r.station + ' · ' + r.division })),
        h('td', { 'data-label': 'Sex', text: r.sex === 'Male' ? 'M' : 'F' }),
        h('td', { class: 'time', 'data-label': 'Contact', text: r.contact }),
        h('td', { class: 'time', 'data-label': 'Time in', text: U.fmtTime(r.timeIn) || '—' }),
        h('td', { class: 'time', 'data-label': 'Time out', text: U.fmtTime(r.timeOut) || '—' }),
        w.accommodation ? h('td', { 'data-label': 'Room' }, r.room ? r.room : (w.roomBy === 'admin'
          ? h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': 'Assign a room to ' + U.fullName(r), text: 'Assign', onclick: function () { openEntryDialog(r, 'e-room'); } })
          : '—')) : null,
        w.accommodation ? h('td', { class: 'small', 'data-label': 'Stay', text: r.checkIn || r.checkOut ? U.fmtShortDate(r.checkIn) + ' – ' + U.fmtShortDate(r.checkOut) : '—' }) : null,
        h('td', { 'data-label': 'Travel Authority' }, r.travelAuthority ? r.travelAuthority : (w.taBy === 'admin'
          ? h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': 'Set Travel Authority for ' + U.fullName(r), text: 'Set', onclick: function () { openEntryDialog(r, 'e-travelAuthority'); } })
          : '—')),
        h('td', { class: 'actions' },
          h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': 'Edit ' + U.fullName(r), onclick: function () { openEntryDialog(r); }, text: 'Edit' }), ' ',
          h('button', { type: 'button', class: 'btn btn--sm btn--danger', 'aria-label': 'Remove ' + U.fullName(r), onclick: function () { removeEntry(r); }, text: 'Remove' }))));
    });
    slot.appendChild(h('div', { class: 'table-wrap', id: 'roster-table' }, h('table', { class: 'roster' }, h('caption', { class: 'sr-only', text: 'Attendees for ' + U.fmtDate(state.day, 'en') + ', page ' + state.page + ' of ' + pages }), h('thead', {}, head), body)));
    slot.appendChild(U.pager(list.length, state.page, PAGE_SIZE, 'attendees', function (p) {
      state.page = p; renderTable(panel);
      var t = document.getElementById('roster-table'); if (t) t.scrollIntoView({ block: 'start' });
    }));
  }

  function markDone(date, done) {
    api('markAccomplished', { workshopId: state.current.id, date: date, done: done }).then(function (res) {
      if (!res.ok) { U.toast(msg(res.error.code), true); return; }
      U.toast(done ? 'Marked as accomplished.' : 'Mark removed.');
      showRows(res.data, state.rows);
    });
  }

  function toggleStatus() {
    var w = state.current;
    var next = Object.assign({}, w, { status: w.status === 'closed' ? 'open' : 'closed' });
    api('saveWorkshop', { workshop: next }).then(function (res) {
      if (!res.ok) { U.toast(msg(res.error.code), true); return; }
      U.toast(next.status === 'closed' ? 'Sign-in closed. The form now shows a closed notice.' : 'Sign-in reopened.');
      showRows(res.data, state.rows);
    });
  }

  /* ---------------- workshop dialog ---------------- */
  var wsDialog = $('#ws-dialog');
  function openWorkshopDialog(w) {
    var form = $('#ws-form'); clearMarks(form); showError('ws-error', '');
    $('#ws-dialog-title').textContent = w ? 'Edit workshop' : 'New workshop';
    $('#ws-title').value = w ? w.title : '';
    $('#ws-venue').value = w ? w.venue : '';
    var today = NQMSApi.manilaNow().date;
    $('#ws-start').value = w ? w.startDate : today;
    $('#ws-end').value = w ? w.endDate : today;
    $('#ws-division').value = w ? w.defaultDivision : 'Agusan del Norte';
    $('#ws-focal').value = w ? (w.focalPerson || '') : '';
    $('#ws-inStart').value = w ? w.timeInStart : '06:00';
    $('#ws-inEnd').value = w ? w.timeInEnd : '08:00';
    $('#ws-outStart').value = w ? w.timeOutStart : '12:00';
    $('#ws-outEnd').value = w ? w.timeOutEnd : '13:00';
    $('#ws-office').value = w ? (w.office || '') : 'Learning Resource Management Section (LRMS)';
    U.$all('input[name="ws-roomBy"]').forEach(function (r) { r.checked = r.value === (w ? w.roomBy : 'attendee'); });
    U.$all('input[name="ws-taBy"]').forEach(function (r) { r.checked = r.value === (w ? w.taBy : 'attendee'); });
    U.$all('input[name="ws-theme"]').forEach(function (r) { r.checked = r.value === (w && w.theme ? w.theme : 'auto'); });
    $('#ws-allCheckIn').value = w ? (w.allCheckIn || '') : '';
    $('#ws-allCheckOut').value = w ? (w.allCheckOut || '') : '';
    $('#ws-allRoom').value = w ? (w.allRoom || '') : '';
    $('#ws-allTA').value = w ? (w.allTA || '') : '';
    $('#ws-overwrite').checked = false;
    $('#ws-overwrite-wrap').dataset.editing = w ? '1' : '';
    U.$all('input[name="ws-acc"]').forEach(function (r) { r.checked = r.value === String(w ? !!w.accommodation : false); });
    U.$all('input[name="ws-status"]').forEach(function (r) { r.checked = r.value === (w ? w.status : 'open'); });
    wsDialog.dataset.id = w ? w.id : '';
    if (w && state.rows.length) {
      showError('ws-error', '');
      $('#ws-error').appendChild(h('div', { class: 'notice notice--info', text: 'Sign-ins already exist. Changing the format or dates does not delete them, but rows outside the new dates will not appear on any sheet.' }));
    }
    syncRoomBy();
    wsDialog.showModal();
    $('#ws-title').focus();
  }
  function syncRoomBy() {
    var val = function (n) { return (U.$('input[name="' + n + '"]:checked') || {}).value; };
    var acc = val('ws-acc') === 'true';
    $('#ws-room-by').hidden = !acc;
    var roomAdmin = acc && val('ws-roomBy') === 'admin', taAdmin = val('ws-taBy') === 'admin';
    $('#ws-all-room').hidden = !roomAdmin;
    $('#ws-all-ta').hidden = !taAdmin;
    $('#ws-overwrite-wrap').hidden = !($('#ws-overwrite-wrap').dataset.editing && (roomAdmin || taAdmin));
  }
  U.$all('input[name="ws-acc"], input[name="ws-roomBy"], input[name="ws-taBy"]').forEach(function (r) { r.addEventListener('change', syncRoomBy); });

  $('#ws-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target; clearMarks(form); showError('ws-error', '');
    var checked = function (n) { var r = U.$('input[name="' + n + '"]:checked'); return r ? r.value : ''; };
    var payload = {
      id: wsDialog.dataset.id || '', title: $('#ws-title').value, venue: $('#ws-venue').value,
      startDate: $('#ws-start').value, endDate: $('#ws-end').value,
      accommodation: checked('ws-acc') === 'true', defaultDivision: $('#ws-division').value, status: checked('ws-status') || 'open',
      focalPerson: $('#ws-focal').value, office: $('#ws-office').value,
      roomBy: checked('ws-roomBy') || 'attendee', taBy: checked('ws-taBy') || 'attendee', theme: checked('ws-theme') || 'auto',
      timeInStart: $('#ws-inStart').value, timeInEnd: $('#ws-inEnd').value,
      timeOutStart: $('#ws-outStart').value, timeOutEnd: $('#ws-outEnd').value,
      allCheckIn: $('#ws-allCheckIn').value, allCheckOut: $('#ws-allCheckOut').value,
      allRoom: $('#ws-allRoom').value, allTA: $('#ws-allTA').value
    };
    var btn = $('#ws-save'); btn.disabled = true; btn.textContent = 'Saving…';
    api('saveWorkshop', { workshop: payload, overwriteAll: $('#ws-overwrite').checked }).then(function (res) {
      btn.disabled = false; btn.textContent = 'Save workshop';
      if (!res.ok) {
        var map = { title: 'ws-title', venue: 'ws-venue', startDate: 'ws-start', endDate: 'ws-end', division: 'ws-division', focalPerson: 'ws-focal', office: 'ws-office',
          timeInStart: 'ws-inStart', timeInEnd: 'ws-inEnd', timeOutStart: 'ws-outStart', timeOutEnd: 'ws-outEnd',
          allCheckIn: 'ws-allCheckIn', allCheckOut: 'ws-allCheckOut', room: 'ws-allRoom' };
        if (!(res.error.field && markField(map[res.error.field], res.error.code))) showError('ws-error', msg(res.error.code));
        return;
      }
      wsDialog.close();
      var applied = res.data.applied ? ' Applied to ' + res.data.applied + ' attendee row' + (res.data.applied === 1 ? '' : 's') + '.' : '';
      U.toast(payload.id ? 'Workshop updated.' + applied : 'Workshop created. Share the QR code with attendees.');
      if (payload.id && !res.data.applied) showRows(res.data, state.rows);
      else loadWorkshops(res.data.id);
    });
  });

  /* ---------------- entry dialog ---------------- */
  var entryDialog = $('#entry-dialog');
  var ENTRY_FIELDS = ['lastName', 'firstName', 'middleInitial', 'sex', 'division', 'station', 'contact', 'travelAuthority', 'timeIn', 'timeOut', 'checkIn', 'checkOut', 'room'];
  function openEntryDialog(r, focusId) {
    var w = state.current, form = $('#entry-form');
    clearMarks(form); showError('entry-error', '');
    state.editing = r;
    $('#entry-dialog-title').textContent = r ? 'Edit attendee' : 'Add walk-in';
    $('#entry-day').textContent = 'Day ' + (w.dates.indexOf(state.day) + 1) + ' · ' + U.fmtWeekday(state.day, 'en');
    var defaults = { division: w.defaultDivision, checkIn: w.allCheckIn || w.startDate, checkOut: w.allCheckOut || w.endDate,
      room: w.allRoom || '', travelAuthority: w.allTA || '', timeIn: r ? '' : NQMSApi.manilaNow().time };
    ENTRY_FIELDS.forEach(function (f) { $('#e-' + f).value = r ? (r[f] || '') : (defaults[f] || ''); });
    $('#e-acc').hidden = !w.accommodation;
    $('#e-apply').checked = true;
    entryDialog.showModal();
    var target = document.getElementById(focusId || 'e-lastName');
    (target && !target.closest('[hidden]') ? target : $('#e-lastName')).focus();
  }
  $('#entry-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var form = e.target; clearMarks(form); showError('entry-error', '');
    var entry = Object.assign({}, state.editing || {}, { workshopId: state.current.id, date: state.editing ? state.editing.date : state.day });
    ENTRY_FIELDS.forEach(function (f) { entry[f] = $('#e-' + f).value; });
    entry.applyToAllDays = $('#e-apply').checked;
    var btn = $('#entry-save'); btn.disabled = true; btn.textContent = 'Saving…';
    api('saveEntry', { entry: entry }).then(function (res) {
      btn.disabled = false; btn.textContent = 'Save';
      if (!res.ok) {
        if (!(res.error.field && markField('e-' + res.error.field, res.error.code))) showError('entry-error', msg(res.error.code));
        return;
      }
      entryDialog.close();
      U.toast(state.editing ? 'Changes saved.' : 'Walk-in added.');
      showRows(state.current, res.data.rows);
    });
  });

  function removeEntry(r) {
    if (!window.confirm('Remove ' + U.fullName(r) + ' from Day ' + (state.current.dates.indexOf(r.date) + 1) + '? This cannot be undone.')) return;
    api('deleteEntry', { id: r.id }).then(function (res) {
      if (!res.ok) { U.toast(msg(res.error.code), true); openWorkshop(state.current.id); return; }
      U.toast('Removed.');
      showRows(state.current, res.data.rows);
    });
  }

  U.$all('dialog').forEach(U.dialogShim);
  U.$all('[data-close]').forEach(function (b) {
    if (b.classList.contains('icon-btn')) b.appendChild(U.icon('close'));
    b.addEventListener('click', function () { b.closest('dialog').close(); });
  });

  /* ---------------- downloads ---------------- */
  var templateCache = {};
  var jszipLoading = null;
  function loadJsZip() {
    if (window.JSZip) return Promise.resolve();
    if (!jszipLoading) jszipLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = 'vendor/jszip.min.js'; s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
    });
    return jszipLoading;
  }
  function loadTemplate(acc) {
    var key = String(!!acc);
    if (templateCache[key]) return Promise.resolve(templateCache[key]);
    return fetch(TEMPLATES[key]).then(function (r) { if (!r.ok) throw new Error('template'); return r.arrayBuffer(); })
      .then(function (buf) { templateCache[key] = buf; return buf; });
  }
  function sheetData(date) {
    var w = state.current;
    var rows = state.rows.filter(function (r) { return r.date === date; }).sort(sorter()).map(function (r) {
      return {
        name: U.fullName(r), division: r.division, sex: r.sex === 'Male' ? 'M' : 'F', station: r.station, contact: r.contact,
        timeIn: U.fmtTime(r.timeIn), timeOut: U.fmtTime(r.timeOut), checkIn: U.fmtShortDate(r.checkIn), checkOut: U.fmtShortDate(r.checkOut),
        room: r.room, travelAuthority: r.travelAuthority
      };
    });
    return { accommodation: !!w.accommodation, title: w.title, venue: w.venue, dateRange: U.fmtRange(w.startDate, w.endDate),
      dayDate: U.fmtDate(date, 'en'), rows: rows, blankRows: state.blankRows, focalPerson: w.focalPerson || '' };
  }
  function slug(s) { return String(s).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'Workshop'; }
  function fileName(date) {
    return 'Attendance_Day' + (state.current.dates.indexOf(date) + 1) + '_' + date + '_' + slug(state.current.title) + '.docx';
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function busy(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = label; }
    else { btn.disabled = false; btn.textContent = ''; btn.appendChild(U.icon('download')); btn.appendChild(document.createTextNode(btn.dataset.label)); }
  }
  function build(date) {
    return Promise.all([loadJsZip(), loadTemplate(state.current.accommodation)]).then(function (r) {
      return NQMSDocx.build(r[1], sheetData(date), { type: 'blob' });
    });
  }
  function downloadDay(date, btn) {
    busy(btn, true, 'Preparing sheet…');
    build(date).then(function (blob) {
      saveBlob(blob, fileName(date)); U.toast('Sheet downloaded: ' + fileName(date));
    }).catch(function () { U.toast(msg('TEMPLATE'), true); }).then(function () { busy(btn, false); });
  }
  function downloadAll(btn) {
    var w = state.current;
    busy(btn, true, 'Preparing ' + w.dates.length + ' sheets…');
    loadJsZip().then(function () {
      var zip = new JSZip();
      return w.dates.reduce(function (p, date) {
        return p.then(function () { return build(date).then(function (blob) { zip.file(fileName(date), blob); }); });
      }, Promise.resolve()).then(function () { return zip.generateAsync({ type: 'blob' }); });
    }).then(function (blob) {
      saveBlob(blob, 'Attendance_AllDays_' + slug(w.title) + '.zip'); U.toast('All sheets downloaded.');
    }).catch(function () { U.toast(msg('TEMPLATE'), true); }).then(function () { busy(btn, false); });
  }

  window.NQMSAdmin = {
    api: api, msg: msg, showWorkshop: showWorkshop, workshops: function () { return state.workshops; },
    downloadAllFor: function (id, btn) { return showWorkshop(id).then(function () { downloadAll(btn); }); }
  };

  /* ---------------- boot ---------------- */
  if (NQMSApi.isDemo) $('#demo-note').hidden = false;

  /* appearance (this device): auto / light / dark */
  var THEME_KEY = 'nqms.theme.admin';
  function setAdminTheme(t) {
    U.applyTheme(t, THEME_KEY);
    U.$all('[data-theme-set]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-theme-set') === t)); });
  }
  U.$all('[data-theme-set]').forEach(function (b) {
    var t = b.getAttribute('data-theme-set');
    b.insertBefore(U.icon(t === 'auto' ? 'auto' : t === 'light' ? 'sun' : 'moon'), b.firstChild);
    b.addEventListener('click', function () { setAdminTheme(t); U.toast(t === 'auto' ? 'Appearance follows this device.' : (t === 'dark' ? 'Dark' : 'Light') + ' mode on.'); });
  });
  setAdminTheme(U.store(THEME_KEY) || 'auto');
  $('#new-ws').addEventListener('click', function () { openWorkshopDialog(null); });
  if (state.pass) {
    busyBar(1);
    NQMSApi.call('bootstrap', { passcode: state.pass, include: sessionGet('nqms.admin.ws') }).then(function (res) {
      busyBar(-1);
      if (res.ok) enterAdmin(res.data); else signOut('');
    });
  } else showLogin('');
})();
