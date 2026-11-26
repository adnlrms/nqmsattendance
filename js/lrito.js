/*
 * LRITO — Liquidation Report Image Template Organizer (admin tab).
 * Builds a photo-documentation PDF for liquidation: rows per day and meal, photos per row, A4 portrait.
 * Photos stay on this device (object URLs) until the PDF is made; nothing is uploaded.
 */
(function () {
  'use strict';
  var U = NQMSUtil, h = U.h, $ = U.$;
  var MEALS = ['Breakfast', 'AM Snacks', 'Lunch', 'PM Snacks', 'Dinner'];
  var DOC_KEY = 'nqms.lrito.doc';
  var WATERMARK = 'LRITO4.0 made by AGNOR-LRMS 2025';
  var MAX_PER_ROW = 6;

  var saved = U.store(DOC_KEY) || {};
  var st = {
    title: saved.title || '', venue: saved.venue || '', start: saved.start || '', end: saved.end || '',
    perRow: saved.perRow || 3, day0: !!saved.day0,
    rows: [],                     // { id, title, slots: [ {url, name} | null ] }
    stats: { added: 0, inserted: 0, edited: 0 },
    built: false
  };
  var seq = 0;

  function saveDoc() {
    U.store(DOC_KEY, { title: st.title, venue: st.venue, start: st.start, end: st.end, perRow: st.perRow, day0: st.day0 });
  }
  function clampPerRow(n) { n = parseInt(n, 10); return Math.max(1, Math.min(MAX_PER_ROW, isNaN(n) ? 3 : n)); }
  function eventDays() {
    if (!st.start || !st.end || st.end < st.start) return 0;
    var n = 0; for (var d = st.start; d <= st.end && n < 62; d = NQMS.addDays(d, 1)) n++;
    return n;
  }
  function newRow(title) { return { id: 'r' + (++seq), title: title, slots: new Array(st.perRow).fill(null) }; }
  function imageCount() { return st.rows.reduce(function (a, r) { return a + r.slots.filter(Boolean).length; }, 0); }
  function freeRow(r) { r.slots.forEach(function (s) { if (s) URL.revokeObjectURL(s.url); }); }

  /** Sort key from a title like "Day 2 - Lunch" → [2, 2]; unknown titles sort last within their day. */
  function keyOf(title) {
    var m = /day\s*(\d+)/i.exec(title || ''); var day = m ? Number(m[1]) : 999;
    var meal = MEALS.findIndex(function (x) { return (title || '').toLowerCase().indexOf(x.toLowerCase()) >= 0; });
    return [day, meal < 0 ? 9 : meal];
  }
  function cmp(a, b) { return a[0] - b[0] || a[1] - b[1]; }

  /* ================= render ================= */
  function show() {
    if (!st.built) build();
    renderStats();
    fillWorkshopPicker();
  }

  function field(id, label, input, hint) {
    input.id = id;
    return h('div', { class: 'field' }, h('label', { for: id, text: label }), input, hint ? h('span', { class: 'hint', text: hint }) : null);
  }

  function build() {
    st.built = true;
    var root = $('#view-lrito'); root.textContent = '';
    root.appendChild(h('div', { class: 'lr-head' },
      h('div', {},
        h('h1', { id: 'lrito-title' }, 'LRITO'),
        h('p', { class: 'lr-sub', text: 'Liquidation Report Image Template Organizer' }),
        h('p', { class: 'muted small', text: 'Arrange meal and activity photos by day, then download the PDF for the liquidation report. Photos stay on this device; nothing is uploaded.' }))));

    // dashboard
    root.appendChild(h('div', { class: 'facts lr-stats', id: 'lr-stats' }));

    // document details
    var title = h('input', { type: 'text', maxlength: 200, value: st.title, oninput: function (e) { st.title = e.target.value; saveDoc(); } });
    var venue = h('input', { type: 'text', maxlength: 200, value: st.venue, oninput: function (e) { st.venue = e.target.value; saveDoc(); } });
    var start = h('input', { type: 'date', value: st.start, onchange: function (e) { st.start = e.target.value; saveDoc(); syncGen(); } });
    var end = h('input', { type: 'date', value: st.end, onchange: function (e) { st.end = e.target.value; saveDoc(); syncGen(); } });
    var per = h('input', { type: 'number', min: 1, max: MAX_PER_ROW, inputmode: 'numeric', value: String(st.perRow),
      onchange: function (e) { st.perRow = clampPerRow(e.target.value); e.target.value = st.perRow; saveDoc(); } });
    var day0 = h('input', { type: 'checkbox', id: 'lr-day0', checked: st.day0 ? true : null, onchange: function (e) { st.day0 = e.target.checked; saveDoc(); } });
    var picker = h('select', { id: 'lr-from-ws', onchange: function (e) { fromWorkshop(e.target.value); e.target.value = ''; } });

    root.appendChild(h('section', { class: 'panel', 'aria-labelledby': 'lr-doc-h' },
      h('div', { class: 'panel__head' }, h('h2', { id: 'lr-doc-h', text: 'Document details' }),
        h('div', { class: 'field field--inline' }, h('label', { for: 'lr-from-ws', class: 'small', text: 'Fill from' }), picker)),
      h('div', { class: 'lr-doc' },
        field('lr-title', 'Document title', title),
        field('lr-venue', 'Venue', venue),
        field('lr-start', 'Event start date', start),
        field('lr-end', 'Event end date', end),
        field('lr-per', 'Photos per row', per, '1 to 6. New rows use this number.')),
      h('label', { class: 'check' }, day0, h('span', { text: 'Include Day 0 (setup / pre-event day) when adding rows' })),
      h('div', { class: 'toolbar' },
        h('button', { type: 'button', class: 'btn btn--primary', id: 'lr-gen-btn', onclick: openGen }, U.icon('calendar'), 'Auto-generate rows'),
        h('button', { type: 'button', class: 'btn', onclick: addRow }, U.icon('plus'), 'Add row'),
        h('button', { type: 'button', class: 'btn', onclick: openInsert }, 'Insert row at position'))));

    root.appendChild(h('div', { id: 'lr-rows', class: 'lr-rows' }));
    root.appendChild(h('div', { class: 'lr-bar' },
      h('span', { class: 'lr-bar__info', id: 'lr-bar-info' }),
      h('button', { type: 'button', class: 'btn btn--clip', id: 'lr-pdf', onclick: downloadPdf }, U.icon('download'), 'Download PDF')));
    syncGen();
    renderRows();
  }

  function syncGen() {
    var b = $('#lr-gen-btn'); if (!b) return;
    var ok = eventDays() > 0;
    b.disabled = !ok;
    b.title = ok ? '' : 'Enter the start and end dates first';
  }

  function fillWorkshopPicker() {
    var sel = $('#lr-from-ws'); if (!sel) return;
    sel.textContent = '';
    sel.appendChild(h('option', { value: '', text: 'a workshop…' }));
    (window.NQMSAdmin ? window.NQMSAdmin.workshops() : []).forEach(function (w) {
      sel.appendChild(h('option', { value: w.id, text: w.title + ' (' + U.fmtRange(w.startDate, w.endDate) + ')' }));
    });
  }
  function fromWorkshop(id) {
    var w = (window.NQMSAdmin ? window.NQMSAdmin.workshops() : []).filter(function (x) { return x.id === id; })[0];
    if (!w) return;
    st.title = w.title; st.venue = w.venue; st.start = w.startDate; st.end = w.endDate; saveDoc();
    $('#lr-title').value = st.title; $('#lr-venue').value = st.venue; $('#lr-start').value = st.start; $('#lr-end').value = st.end;
    syncGen();
    U.toast('Details filled from “' + w.title + '”.');
  }

  function renderStats() {
    var box = $('#lr-stats'); if (!box) return;
    var days = {};
    st.rows.forEach(function (r) { var k = keyOf(r.title)[0]; if (k !== 999) days[k] = 1; });
    var nDays = Object.keys(days).length || Math.ceil(st.rows.length / 5);
    box.textContent = '';
    [[st.rows.length, 'rows', nDays + ' day' + (nDays === 1 ? '' : 's')],
     [imageCount(), 'photos', 'placed in rows'],
     [st.stats.added, 'added', 'with Add row or Auto-generate'],
     [st.stats.inserted, 'inserted', 'with Insert row'],
     [st.stats.edited, 'edited', 'photo slots changed']].forEach(function (f) {
      box.appendChild(h('div', { class: 'fact' }, h('div', { class: 'fact__num', text: String(f[0]) }),
        h('div', { class: 'fact__label', text: f[1] }), h('div', { class: 'small muted', text: f[2] })));
    });
    var info = $('#lr-bar-info');
    if (info) info.textContent = st.rows.length ? st.rows.length + ' rows · ' + imageCount() + ' photos' : 'Add rows to start';
    var pdf = $('#lr-pdf'); if (pdf) pdf.disabled = !st.rows.length;
  }

  function renderRows() {
    var box = $('#lr-rows'); box.textContent = '';
    if (!st.rows.length) {
      box.appendChild(h('div', { class: 'panel state' }, U.icon('calendar'),
        h('h2', { text: 'No rows yet' }),
        h('p', { class: 'muted', text: 'Set the event dates and use Auto-generate rows to make one row per meal per day, or add rows one at a time.' })));
    }
    st.rows.forEach(function (r) { box.appendChild(rowEl(r)); });
    renderStats();
  }

  function rerenderRow(r) {
    var old = document.getElementById('lr-' + r.id);
    if (old) old.replaceWith(rowEl(r));
    renderStats();
  }

  function rowEl(r) {
    var titleId = 'lr-t-' + r.id;
    var count = h('select', { id: 'lr-c-' + r.id, 'aria-label': 'Photos in ' + (r.title || 'this row'),
      onchange: function (e) { setCount(r, Number(e.target.value)); } });
    for (var n = 1; n <= MAX_PER_ROW; n++) count.appendChild(h('option', { value: String(n), text: n + (n === 1 ? ' photo' : ' photos'), selected: n === r.slots.length ? true : null }));
    var grid = h('div', { class: 'lr-grid' });
    r.slots.forEach(function (s, i) { grid.appendChild(slotEl(r, i)); });
    var remove = h('button', { type: 'button', class: 'btn btn--sm btn--danger', text: 'Remove row', 'aria-label': 'Remove row ' + r.title,
      onclick: function (e) {
        var b = e.currentTarget;
        if (r.slots.some(Boolean) && b.dataset.armed !== '1') {
          b.dataset.armed = '1'; b.textContent = 'Tap again to remove';
          b.setAttribute('aria-label', 'Tap again to remove ' + r.title + ' and its photos');
          setTimeout(function () { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Remove row'; b.setAttribute('aria-label', 'Remove row ' + r.title); } }, 4000);
          return;
        }
        freeRow(r);
        st.rows = st.rows.filter(function (x) { return x !== r; });
        renderRows(); U.toast('Row removed.');
      } });
    return h('section', { class: 'panel lr-row', id: 'lr-' + r.id, 'aria-labelledby': titleId },
      h('div', { class: 'lr-row__head' },
        h('label', { class: 'sr-only', for: titleId, text: 'Row title' }),
        h('input', { type: 'text', class: 'lr-row__title', id: titleId, value: r.title, maxlength: 120,
          oninput: function (e) { r.title = e.target.value; }, onchange: renderStats }),
        h('div', { class: 'toolbar' },
          h('button', { type: 'button', class: 'btn btn--sm btn--primary', onclick: function () { pickFiles(r, null); } }, U.icon('plus'), 'Add photos'),
          count, remove)),
      grid);
  }

  function slotEl(r, i) {
    var s = r.slots[i];
    var label = 'Photo ' + (i + 1) + ' of ' + r.slots.length + ', ' + (r.title || 'row');
    if (!s) {
      return h('button', { type: 'button', class: 'lr-slot', 'aria-label': 'Add ' + label, onclick: function () { pickFiles(r, i); } },
        U.icon('plus'), h('span', { text: 'Add photo' }));
    }
    var img = h('img', { src: s.url, alt: label, loading: 'lazy', decoding: 'async' });
    return h('figure', { class: 'lr-slot lr-slot--full' }, img,
      h('button', { type: 'button', class: 'lr-slot__swap', 'aria-label': 'Replace ' + label, onclick: function () { pickFiles(r, i); } }),
      h('button', { type: 'button', class: 'lr-slot__del', 'aria-label': 'Delete ' + label, onclick: function () {
        URL.revokeObjectURL(s.url); r.slots[i] = null; rerenderRow(r); U.toast('Photo deleted.');
      } }, U.icon('close')));
  }

  /* ================= rows ================= */
  function defaultTitle(position) {
    var dayNumber = Math.floor(position / 5) + (st.day0 ? 0 : 1);
    return 'Day ' + dayNumber + ' - ' + MEALS[position % 5];
  }
  function addRow() {
    st.rows.push(newRow(defaultTitle(st.rows.length)));
    st.stats.added++;
    renderRows();
    var last = st.rows[st.rows.length - 1];
    var t = document.getElementById('lr-t-' + last.id); if (t) t.scrollIntoView({ block: 'center' });
  }
  function setCount(r, n) {
    n = clampPerRow(n);
    var keep = r.slots.filter(Boolean);
    keep.slice(n).forEach(function (s) { URL.revokeObjectURL(s.url); });
    var slots = new Array(n).fill(null);
    keep.slice(0, n).forEach(function (s, i) { slots[i] = s; });
    r.slots = slots;
    st.stats.edited++;
    rerenderRow(r);
    U.toast('Row now has ' + n + ' photo slot' + (n === 1 ? '' : 's') + '.');
  }

  /** index = a single slot to fill/replace; null = fill the row from the first slot (batch). */
  function pickFiles(r, index) {
    var input = h('input', { type: 'file', accept: 'image/*', multiple: index === null ? true : null, hidden: true });
    document.body.appendChild(input);
    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files || []).filter(function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(f.name); });
      input.remove();
      if (!files.length) return;
      if (index !== null) {
        if (r.slots[index]) URL.revokeObjectURL(r.slots[index].url);
        r.slots[index] = { url: URL.createObjectURL(files[0]), name: files[0].name };
      } else {
        r.slots.forEach(function (s) { if (s) URL.revokeObjectURL(s.url); });
        r.slots = r.slots.map(function (_, i) { return files[i] ? { url: URL.createObjectURL(files[i]), name: files[i].name } : null; });
        if (files.length > r.slots.length) U.toast('This row holds ' + r.slots.length + ' photos; ' + (files.length - r.slots.length) + ' were not added. Raise the photo count to fit more.', true);
      }
      rerenderRow(r);
    });
    input.click();
  }

  /* ================= auto-generate ================= */
  var genDialog = $('#lr-gen-dialog');
  U.$all('.meal-grid').forEach(function (g) {
    var prefix = g.getAttribute('data-prefix');
    MEALS.forEach(function (m, i) {
      g.appendChild(h('label', { class: 'check meal' }, h('input', { type: 'checkbox', id: prefix + '-' + i, checked: true }), h('span', { text: m })));
    });
  });
  $('#lr-gen-day0').addEventListener('change', function (e) { $('#lr-gen-day0-meals').hidden = !e.target.checked; });

  function openGen() {
    var n = eventDays();
    if (!n) { U.toast('Enter the start and end dates first.', true); return; }
    $('#lr-gen-days').textContent = 'The event has ' + n + ' day' + (n === 1 ? '' : 's') + ' (' + U.fmtRange(st.start, st.end) + '). Choose the meals to make rows for.';
    $('#lr-gen-day0').checked = st.day0;
    $('#lr-gen-day0-meals').hidden = !st.day0;
    var warn = $('#lr-gen-warn'); warn.textContent = '';
    if (st.rows.length) warn.appendChild(h('div', { class: 'notice notice--warn', text: 'This replaces your ' + st.rows.length + ' current rows' + (imageCount() ? ' and their ' + imageCount() + ' photos' : '') + '.' }));
    $('#lr-gen-error').textContent = '';
    genDialog.showModal();
  }
  $('#lr-gen-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var day0 = $('#lr-gen-day0').checked;
    var pick = function (p) { return MEALS.map(function (_, i) { return $('#' + p + '-' + i).checked; }); };
    var reg = pick('reg'), d0 = pick('d0');
    var err = $('#lr-gen-error'); err.textContent = '';
    if (!reg.some(Boolean)) { err.appendChild(h('div', { class: 'notice notice--err', role: 'alert', text: 'Choose at least one meal for Day 1 onwards.' })); return; }
    if (day0 && !d0.some(Boolean)) { err.appendChild(h('div', { class: 'notice notice--err', role: 'alert', text: 'Choose at least one meal for Day 0, or untick Day 0.' })); return; }
    st.rows.forEach(freeRow);
    st.rows = [];
    if (day0) MEALS.forEach(function (m, i) { if (d0[i]) st.rows.push(newRow('Day 0 - ' + m)); });
    var n = eventDays();
    for (var d = 1; d <= n; d++) MEALS.forEach(function (m, i) { if (reg[i]) st.rows.push(newRow('Day ' + d + ' - ' + m)); });
    st.day0 = day0; saveDoc(); $('#lr-day0').checked = day0;
    st.stats.added += st.rows.length;
    genDialog.close();
    renderRows();
    U.toast('Made ' + st.rows.length + ' rows for ' + n + ' day' + (n === 1 ? '' : 's') + (day0 ? ' plus Day 0' : '') + '.');
  });

  /* ================= insert ================= */
  var insDialog = $('#lr-ins-dialog');
  function openInsert() {
    var maxDay = Math.max(eventDays(), 0);
    st.rows.forEach(function (r) { var k = keyOf(r.title)[0]; if (k !== 999) maxDay = Math.max(maxDay, k); });
    var daySel = $('#lr-ins-day'); daySel.textContent = '';
    for (var d = st.day0 ? 0 : 1; d <= maxDay + 1; d++) daySel.appendChild(h('option', { value: String(d), text: 'Day ' + d }));
    var mealSel = $('#lr-ins-meal'); mealSel.textContent = '';
    MEALS.forEach(function (m, i) { mealSel.appendChild(h('option', { value: String(i), text: m })); });
    insDialog.showModal();
  }
  $('#lr-ins-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var day = Number($('#lr-ins-day').value), meal = Number($('#lr-ins-meal').value);
    var row = newRow('Day ' + day + ' - ' + MEALS[meal]);
    var key = [day, meal];
    var at = st.rows.findIndex(function (r) { return cmp(keyOf(r.title), key) > 0; });
    if (at < 0) st.rows.push(row); else st.rows.splice(at, 0, row);
    st.stats.inserted++;
    insDialog.close();
    renderRows();
    var t = document.getElementById('lr-t-' + row.id); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); }
    U.toast('Inserted Day ' + day + ' - ' + MEALS[meal] + '.');
  });

  /* ================= PDF ================= */
  var jspdfLoading = null;
  function loadJsPdf() {
    if (window.jspdf) return Promise.resolve();
    if (!jspdfLoading) jspdfLoading = new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = 'vendor/jspdf.umd.min.js'; s.onload = resolve; s.onerror = function () { jspdfLoading = null; reject(); };
      document.head.appendChild(s);
    });
    return jspdfLoading;
  }
  function loadImage(url) {
    return new Promise(function (resolve, reject) { var i = new Image(); i.onload = function () { resolve(i); }; i.onerror = reject; i.src = url; });
  }
  var canvas = null;
  /** Centre-crops to the 4:5 slot (as shown on screen) and compresses to JPEG. */
  function toJpeg(img) {
    canvas = canvas || document.createElement('canvas');
    var W = 600, H = 750, ratio = W / H;
    var sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
    if (sw / sh > ratio) { sx = (sw - sh * ratio) / 2; sw = sh * ratio; } else { sy = (sh - sw / ratio) / 2; sh = sw / ratio; }
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
    return canvas.toDataURL('image/jpeg', 0.85);
  }
  function progress(p, text) {
    $('#lr-progress').hidden = false;
    $('#lr-progress-bar').value = p;
    $('#lr-progress-text').textContent = text;
    return new Promise(function (r) { requestAnimationFrame(function () { setTimeout(r, 0); }); });
  }

  function downloadPdf() {
    if (!st.rows.length) return;
    var btn = $('#lr-pdf'); btn.disabled = true;
    var total = imageCount(), done = 0;
    progress(2, 'Loading the PDF tool…').then(loadJsPdf).then(async function () {
      var doc = new window.jspdf.jsPDF({ orientation: 'p', unit: 'in', format: 'a4', compress: true });
      var PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight(), M = 1, UW = PW - 2 * M;
      var IW = 2, IH = 2.5, GAP = 0.1;
      function mark() {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(128, 128, 128);
        doc.text(WATERMARK, PW - M, PH - 0.3, { align: 'right' });
        doc.setTextColor(0, 0, 0);
      }
      function centred(text, y) {
        var lines = doc.splitTextToSize(text, UW);
        lines.forEach(function (l, i) { doc.text(l, PW / 2, y + i * 0.2, { align: 'center' }); });
        return y + lines.length * 0.2;
      }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
      var y = centred(st.title || 'Liquidation Report Photos', 0.5) + 0.3;
      if (st.venue) y = centred('Venue: ' + st.venue, y) + 0.2;
      if (st.start || st.end) y = centred('Event Duration: ' + U.fmtRange(st.start || st.end, st.end || st.start), y) + 0.2;
      mark();
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10);

      for (var ri = 0; ri < st.rows.length; ri++) {
        var r = st.rows[ri];
        var imgs = r.slots.filter(Boolean);
        var lines = r.title ? doc.splitTextToSize(r.title, UW) : [];
        if (y + lines.length * 0.2 + (imgs.length ? IH : 0) + 0.5 > PH - M) { doc.addPage(); mark(); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); y = M; }
        lines.forEach(function (l) { doc.text(l, M, y); y += 0.2; });
        var perLine = Math.max(1, Math.floor((UW + GAP) / (IW + GAP)));
        for (var k = 0; k < imgs.length; k += perLine) {
          var chunk = imgs.slice(k, k + perLine);
          var x0 = (PW - (chunk.length * IW + (chunk.length - 1) * GAP)) / 2;
          if (y + IH > PH - M) { doc.addPage(); mark(); doc.setFont('helvetica', 'normal'); doc.setFontSize(10); y = M; }
          for (var j = 0; j < chunk.length; j++) {
            done++;
            await progress(5 + Math.round(done / Math.max(total, 1) * 88), 'Adding photo ' + done + ' of ' + total + '…');
            try {
              var data = toJpeg(await loadImage(chunk[j].url));
              doc.addImage(data, 'JPEG', x0 + j * (IW + GAP), y, IW, IH);
            } catch (e) {
              doc.setDrawColor(180); doc.rect(x0 + j * (IW + GAP), y, IW, IH);
              doc.text('Photo could not be read', x0 + j * (IW + GAP) + 0.15, y + IH / 2);
            }
          }
          y += IH + (k + perLine < imgs.length ? 0.2 : 0);
        }
        y += 0.5;
      }
      await progress(97, 'Saving the PDF…');
      var name = (st.title || 'LRITO Liquidation Photos').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) + '.pdf';
      doc.save(name);
      if (canvas) { canvas.width = canvas.height = 0; }
      U.toast('PDF downloaded: ' + name);
    }).catch(function () {
      U.toast("Couldn't make the PDF. Check the connection once (to load the PDF tool) and try again.", true);
    }).then(function () {
      $('#lr-progress').hidden = true; btn.disabled = !st.rows.length;
    });
  }

  // Warn before leaving the page while photos are in rows (they are not saved anywhere).
  window.addEventListener('beforeunload', function (e) { if (imageCount()) { e.preventDefault(); e.returnValue = ''; } });

  window.NQMSLrito = { show: show, _state: st };
})();
