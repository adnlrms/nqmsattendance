/* Admin: Calendar & history, and Analytics. Uses window.NQMSAdmin from admin.js. */
(function () {
  'use strict';
  var U = NQMSUtil, h = U.h, $ = U.$;
  var A = function () { return window.NQMSAdmin; };
  var WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var cal = { month: '', page: 1 };  // 'YYYY-MM'; page of the finished-workshops table
  var an = { year: String(new Date().getFullYear()) };

  function today() { return NQMSApi.manilaNow().date; }
  function monthLabel(ym) { return U.fmtDate(ym + '-01', 'en', { month: 'long', year: 'numeric' }); }
  function shiftMonth(ym, n) {
    var p = ym.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1 + n, 1));
    return d.toISOString().slice(0, 7);
  }
  function dayStatus(w, d) {
    if ((w.accomplished || []).indexOf(d) >= 0) return 'done';
    if (d < today()) return 'pending';
    if (d === today()) return 'today';
    return 'upcoming';
  }
  var STATUS_TEXT = { done: 'sheet accomplished', pending: 'sheet not yet accomplished', today: 'today', upcoming: 'upcoming' };

  /* ================= Calendar & history ================= */
  function renderCalendar() {
    var root = $('#view-calendar'); root.textContent = '';
    var ws = A().workshops();
    if (!cal.month) cal.month = today().slice(0, 7);

    var head = h('div', { class: 'panel__head' },
      h('div', {}, h('h1', { text: 'Calendar & history' }),
        h('p', { class: 'muted', text: 'Every workshop day and whether its attendance sheet has been signed and filed.' })),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': 'Previous month', text: '‹ Prev', onclick: function () { cal.month = shiftMonth(cal.month, -1); renderCalendar(); } }),
        h('button', { type: 'button', class: 'btn btn--sm', text: 'This month', onclick: function () { cal.month = today().slice(0, 7); renderCalendar(); } }),
        h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': 'Next month', text: 'Next ›', onclick: function () { cal.month = shiftMonth(cal.month, 1); renderCalendar(); } })));

    var panel = h('div', { class: 'panel' }, head, h('h2', { class: 'cal-month', id: 'cal-title', text: monthLabel(cal.month) }));

    // grid (Mon-first)
    var first = cal.month + '-01';
    var p = first.split('-').map(Number);
    var dow = (new Date(Date.UTC(p[0], p[1] - 1, 1)).getUTCDay() + 6) % 7;
    var start = NQMS.addDays(first, -dow);
    var grid = h('div', { class: 'cal', role: 'grid', 'aria-labelledby': 'cal-title' });
    var hr = h('div', { class: 'cal__row cal__row--head', role: 'row' });
    WEEKDAYS.forEach(function (d) { hr.appendChild(h('div', { class: 'cal__wd', role: 'columnheader', text: d })); });
    grid.appendChild(hr);
    var d = start;
    for (var week = 0; week < 6; week++) {
      if (week > 0 && d.slice(0, 7) !== cal.month) break;
      var row = h('div', { class: 'cal__row', role: 'row' });
      for (var i = 0; i < 7; i++) {
        var inMonth = d.slice(0, 7) === cal.month;
        var cell = h('div', { class: 'cal__day' + (inMonth ? '' : ' cal__day--out') + (d === today() ? ' cal__day--today' : ''), role: 'gridcell' },
          h('span', { class: 'cal__num', text: String(Number(d.slice(8))) }));
        ws.forEach(function (w) {
          if (d < w.startDate || d > w.endDate) return;
          var st = dayStatus(w, d);
          var day = d;
          cell.appendChild(h('button', { type: 'button', class: 'chip chip--' + st,
            'aria-label': w.title + ', Day ' + (w.dates.indexOf(d) + 1) + ', ' + STATUS_TEXT[st],
            title: w.title + ' — ' + STATUS_TEXT[st],
            onclick: function () { A().showWorkshop(w.id, day); } },
            st === 'done' ? h('span', { class: 'chip__mark', 'aria-hidden': 'true', text: '✓' }) : null,
            h('span', { class: 'chip__text', text: w.title })));
        });
        row.appendChild(cell);
        d = NQMS.addDays(d, 1);
      }
      grid.appendChild(row);
    }
    panel.appendChild(h('div', { class: 'cal-wrap' }, grid));

    // phone layout: only the days that have workshops, as a list
    var list = h('ul', { class: 'cal-list', 'aria-label': 'Workshop days in ' + monthLabel(cal.month) });
    var lastDay = NQMS.addDays(shiftMonth(cal.month, 1) + '-01', -1);
    for (var x = cal.month + '-01'; x <= lastDay; x = NQMS.addDays(x, 1)) {
      var todays = ws.filter(function (w) { return x >= w.startDate && x <= w.endDate; });
      if (!todays.length) continue;
      var chips = h('div', { class: 'cal-list__chips' });
      todays.forEach(function (w) {
        var st = dayStatus(w, x), dd = x;
        chips.appendChild(h('button', { type: 'button', class: 'chip chip--' + st,
          'aria-label': w.title + ', Day ' + (w.dates.indexOf(dd) + 1) + ', ' + STATUS_TEXT[st],
          onclick: function () { A().showWorkshop(w.id, dd); } },
          st === 'done' ? h('span', { class: 'chip__mark', 'aria-hidden': 'true', text: '✓' }) : null,
          h('span', { class: 'chip__text', text: w.title })));
      });
      list.appendChild(h('li', { class: 'cal-list__day' + (x === today() ? ' cal-list__day--today' : '') },
        h('span', { class: 'cal-list__date', text: U.fmtDate(x, 'en', { weekday: 'short', month: 'short', day: 'numeric' }) }), chips));
    }
    if (!list.children.length) list.appendChild(h('li', { class: 'muted', text: 'No workshop days this month.' }));
    panel.appendChild(list);
    panel.appendChild(h('ul', { class: 'legend' },
      h('li', {}, h('span', { class: 'chip chip--done chip--key', text: '✓' }), 'Sheet accomplished'),
      h('li', {}, h('span', { class: 'chip chip--pending chip--key' }), 'Held, sheet not yet marked'),
      h('li', {}, h('span', { class: 'chip chip--today chip--key' }), 'Today'),
      h('li', {}, h('span', { class: 'chip chip--upcoming chip--key' }), 'Upcoming')));

    // this month's agenda (useful on phones where the grid is tight)
    var monthWs = ws.filter(function (w) { return w.startDate.slice(0, 7) <= cal.month && w.endDate.slice(0, 7) >= cal.month; })
      .sort(function (a, b) { return a.startDate < b.startDate ? -1 : 1; });
    var agenda = h('div', { class: 'agenda' }, h('h3', { text: 'Workshops in ' + monthLabel(cal.month) }));
    if (!monthWs.length) agenda.appendChild(h('p', { class: 'muted', text: 'No workshops this month.' }));
    monthWs.forEach(function (w) {
      agenda.appendChild(h('button', { type: 'button', class: 'agenda__item', onclick: function () { A().showWorkshop(w.id); } },
        h('span', { class: 'agenda__date', text: U.fmtRange(w.startDate, w.endDate) }),
        h('span', { class: 'agenda__title', text: w.title }),
        h('span', { class: 'agenda__dots', 'aria-label': 'Sheets: ' + w.dates.map(function (x, i) { return 'Day ' + (i + 1) + ' ' + STATUS_TEXT[dayStatus(w, x)]; }).join(', ') },
          w.dates.map(function (x) { return h('span', { class: 'dot dot--' + dayStatus(w, x) }); }))));
    });
    panel.appendChild(agenda);
    root.appendChild(panel);

    // finished workshops (all time)
    var done = ws.filter(function (w) { return w.phase === 'finished'; })
      .sort(function (a, b) { return a.endDate < b.endDate ? 1 : -1; });
    var hist = h('div', { class: 'panel' }, h('h2', { text: 'Finished workshops' }));
    if (!done.length) {
      hist.appendChild(h('p', { class: 'muted', text: 'Workshops move here the day after their last day.' }));
    } else {
      var body = h('tbody');
      var pages = Math.max(1, Math.ceil(done.length / 20));
      if (cal.page > pages) cal.page = pages;
      done.slice((cal.page - 1) * 20, cal.page * 20).forEach(function (w) {
        var count = Object.keys(w.counts || {}).reduce(function (a, k) { return a + w.counts[k]; }, 0);
        var acc = (w.accomplished || []).length, total = w.dates.length;
        body.appendChild(h('tr', {},
          h('td', { class: 'name-cell' }, h('strong', { text: w.title }), h('span', { class: 'sub', text: w.venue })),
          h('td', { class: 'nowrap', 'data-label': 'Dates', text: U.fmtRange(w.startDate, w.endDate) }),
          h('td', { 'data-label': 'Focal person' }, w.focalPerson || '—', h('span', { class: 'sub', text: w.office || '' })),
          h('td', { class: 'num-r', 'data-label': 'Sign-ins', text: String(count) }),
          h('td', { 'data-label': 'Sheets' }, h('span', { class: 'tag ' + (acc >= total ? 'tag--done' : 'tag--pending'), text: acc + ' of ' + total + (acc >= total ? ' · complete' : ' · incomplete') })),
          h('td', { class: 'actions' },
            h('button', { type: 'button', class: 'btn btn--sm', text: 'Open', 'aria-label': 'Open ' + w.title, onclick: function () { A().showWorkshop(w.id); } }), ' ',
            h('button', { type: 'button', class: 'btn btn--sm', text: 'Sheets (.zip)', 'aria-label': 'Download all sheets of ' + w.title,
              onclick: function (e) { A().downloadAllFor(w.id, e.currentTarget); } }))));
      });
      hist.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'roster' },
        h('caption', { class: 'sr-only', text: 'Finished workshops' }),
        h('thead', {}, h('tr', {}, h('th', { text: 'Workshop' }), h('th', { text: 'Dates' }), h('th', { text: 'Focal person · Office' }),
          h('th', { class: 'num-r', text: 'Sign-ins' }), h('th', { text: 'Sheets accomplished' }), h('th', {}, h('span', { class: 'sr-only', text: 'Actions' })))),
        body)));
      hist.appendChild(U.pager(done.length, cal.page, 20, 'workshops', function (p) { cal.page = p; renderCalendar(); }));
    }
    root.appendChild(hist);
  }

  /* ================= Analytics ================= */
  function bars(title, items, opts) {
    opts = opts || {};
    var max = items.reduce(function (m, x) { return Math.max(m, x.count); }, 0) || 1;
    var box = h('section', { class: 'panel' }, h('h2', { text: title }));
    if (opts.note) box.appendChild(h('p', { class: 'muted small', text: opts.note }));
    if (!items.length) { box.appendChild(h('p', { class: 'muted', text: 'No sign-ins yet.' })); return box; }
    var list = h('ul', { class: 'bars' });
    items.forEach(function (x) {
      var fill = h('span', { class: 'bar__fill' });
      fill.style.width = Math.max(2, Math.round(x.count / max * 100)) + '%';
      list.appendChild(h('li', { class: 'bar' },
        h('span', { class: 'bar__label' }, x.name, x.sub ? h('span', { class: 'sub', text: x.sub }) : null),
        h('span', { class: 'bar__track', 'aria-hidden': 'true' }, fill),
        h('span', { class: 'bar__value', text: String(x.count) })));
    });
    box.appendChild(list);
    return box;
  }

  function renderAnalytics(data) {
    var root = $('#view-analytics'); root.textContent = '';
    var t = data.totals;
    var years = data.years.slice();
    if (an.year && years.indexOf(an.year) < 0) years.unshift(an.year);
    var sel = h('select', { id: 'an-year', 'aria-label': 'Year', onchange: function (e) { an.year = e.target.value; load(); } },
      h('option', { value: '', text: 'All years', selected: !an.year ? true : null }),
      years.map(function (y) { return h('option', { value: y, text: y, selected: an.year === y ? true : null }); }));
    var period = an.year ? 'in ' + an.year : 'since the first recorded workshop';

    root.appendChild(h('div', { class: 'panel__head' },
      h('h1', { text: 'Analytics' }), h('div', { class: 'field field--inline' }, h('label', { for: 'an-year', text: 'Show' }), sel)));

    // signature: the one number that matters
    var hero = h('section', { class: 'reach' },
      h('div', { class: 'reach__num', text: t.participants.toLocaleString('en-PH') }),
      h('div', { class: 'reach__text' },
        h('p', { class: 'reach__lead', text: (t.participants === 1 ? 'teacher or staff member' : 'teachers and personnel') + ' were given a chance to join a workshop ' + period + '.' }),
        h('p', { class: 'muted', text: 'Counted once each, however many days or workshops they attended. ' +
          (t.repeatParticipants ? t.repeatParticipants + ' of them joined two or more workshops.' : '') })));
    root.appendChild(hero);

    var female = t.female, male = t.male, both = female + male || 1;
    var split = h('div', { class: 'split', role: 'img', 'aria-label': female + ' female, ' + male + ' male' });
    var fs = h('span', { class: 'split__f' }); fs.style.width = (female / both * 100) + '%';
    var ms = h('span', { class: 'split__m' }); ms.style.width = (male / both * 100) + '%';
    split.appendChild(fs); split.appendChild(ms);

    root.appendChild(h('div', { class: 'facts' },
      fact(String(t.workshops), 'workshops', t.finished + ' finished · ' + t.ongoing + ' ongoing · ' + t.upcoming + ' upcoming'),
      fact(String(t.personDays), 'days of attendance', 'one person on one day = 1'),
      fact(t.sheetsDone + '/' + t.sheetsTotal, 'sheets accomplished', t.sheetsTotal - t.sheetsDone ? (t.sheetsTotal - t.sheetsDone) + ' held days still to mark' : 'all held days marked'),
      h('div', { class: 'fact' }, h('div', { class: 'fact__label', text: 'Female · Male' }), split,
        h('div', { class: 'small muted', text: female + ' female · ' + male + ' male' }))));

    var grid = h('div', { class: 'an-grid' });
    grid.appendChild(bars('Participants per workshop', data.byWorkshop.map(function (w) {
      return { name: w.title, sub: U.fmtRange(w.startDate, w.endDate) + (w.office ? ' · ' + w.office : ''), count: w.participants };
    })));
    grid.appendChild(bars('Participants by division', data.byDivision));
    grid.appendChild(bars('Top stations / schools', data.byStation, { note: 'Reached ' + data.stationCount + ' stations or schools in all.' }));
    grid.appendChild(bars('Participants by month', data.byMonth.map(function (m) { return { name: monthLabel(m.month), count: m.participants }; }),
      { note: 'Each workshop counted in the month it started.' }));
    root.appendChild(grid);
  }
  function fact(num, label, sub) {
    return h('div', { class: 'fact' }, h('div', { class: 'fact__num', text: num }), h('div', { class: 'fact__label', text: label }),
      sub ? h('div', { class: 'small muted', text: sub }) : null);
  }

  function load() {
    var root = $('#view-analytics');
    root.textContent = '';
    root.appendChild(h('div', { class: 'panel' }, h('div', { class: 'skel skel--h' }), h('div', { class: 'skel' })));
    A().api('analytics', { year: an.year }).then(function (res) {
      if (!res.ok) { root.textContent = ''; root.appendChild(h('div', { class: 'notice notice--err', role: 'alert', text: A().msg(res.error.code) })); return; }
      renderAnalytics(res.data);
    });
  }

  window.NQMSAdminViews = {
    show: function (view) { if (view === 'calendar') renderCalendar(); else if (view === 'analytics') load(); }
  };
})();
