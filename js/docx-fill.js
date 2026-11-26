/*
 * Fills the NQMS Daily Attendance Sheet templates (.docx) for one workshop day.
 * Only the activity header, the day's DATE cell and the table rows are touched; the letterhead,
 * footer, signatories and privacy box come straight from the original template.
 * Works in the browser (globals JSZip, DOMParser, XMLSerializer) and in Node (pass deps).
 */
var NQMSDocx = (function () {
  'use strict';
  var W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';

  // Column order in each template (index → field). Signature columns stay empty on purpose.
  var COLUMNS = {
    noAccommodation: ['no', 'name', 'division', 'sex', 'station', 'contact', 'timeIn', '', 'timeOut', '', 'travelAuthority'],
    withAccommodation: ['no', 'name', 'division', 'sex', 'station', 'contact', 'timeIn', '', 'timeOut', '', 'checkIn', 'checkOut', 'room', 'travelAuthority']
  };
  // Font size in half-points for filled cells. The accommodation sheet has very narrow columns.
  var SIZES = {
    noAccommodation: { def: 20, name: 20, station: 18, contact: 16, timeIn: 17, timeOut: 17 },
    withAccommodation: { def: 16, name: 17, station: 16, contact: 14, timeIn: 15, timeOut: 15 }
  };
  // Column widths (twips). The original with-accommodation template gives NAME about half an inch,
  // which fits three people per page; these widths keep every column but give names room.
  // null = keep the template's widths.
  var WIDTHS = {
    noAccommodation: null,
    withAccommodation: [500, 2000, 1000, 500, 1450, 1250, 750, 1050, 750, 1050, 850, 850, 900, 1000]
  };

  function applyWidths(doc, tbl, widths) {
    var total = widths.reduce(function (a, b) { return a + b; }, 0);
    var grid = kids(tbl, 'tblGrid')[0];
    kids(grid, 'gridCol').forEach(function (gc, i) { gc.setAttributeNS(W, 'w:w', String(widths[i])); });
    kids(tbl, 'tr').forEach(function (tr) {
      var col = 0;
      kids(tr, 'tc').forEach(function (tc) {
        var tcPr = kids(tc, 'tcPr')[0];
        var spanEl = tcPr && kids(tcPr, 'gridSpan')[0];
        var span = spanEl ? Number(spanEl.getAttributeNS(W, 'val')) || 1 : 1;
        var w = 0;
        for (var k = col; k < col + span && k < widths.length; k++) w += widths[k];
        col += span;
        var tcW = tcPr && kids(tcPr, 'tcW')[0];
        if (tcW) {
          tcW.setAttributeNS(W, 'w:w', String(Math.round(w / total * 5000)));
          tcW.setAttributeNS(W, 'w:type', 'pct');
        }
      });
    });
  }

  function kids(el, local) {
    var out = [];
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === local) out.push(n);
    return out;
  }
  function textOf(el) {
    var ts = el.getElementsByTagNameNS(W, 't');
    var s = '';
    for (var i = 0; i < ts.length; i++) s += ts[i].textContent;
    return s;
  }
  function insideTable(el) {
    for (var p = el.parentNode; p; p = p.parentNode) if (p.localName === 'tbl') return true;
    return false;
  }
  function stripIds(el) {
    var all = [el].concat(Array.prototype.slice.call(el.getElementsByTagName('*')));
    all.forEach(function (n) {
      if (n.removeAttributeNS) { n.removeAttributeNS(W14, 'paraId'); n.removeAttributeNS(W14, 'textId'); }
    });
  }
  function el(doc, name) { return doc.createElementNS(W, 'w:' + name); }

  function setSize(doc, rPr, halfPoints) {
    ['sz', 'szCs'].forEach(function (tag) {
      var e = kids(rPr, tag)[0];
      if (!e) { e = el(doc, tag); rPr.appendChild(e); }
      e.setAttributeNS(W, 'w:val', String(halfPoints));
    });
  }

  function makeRun(doc, value, rPrSource, halfPoints) {
    var r = el(doc, 'r');
    var rPr = rPrSource ? rPrSource.cloneNode(true) : el(doc, 'rPr');
    if (rPr.localName !== 'rPr') rPr = el(doc, 'rPr');
    if (halfPoints) setSize(doc, rPr, halfPoints);
    r.appendChild(rPr);
    var t = el(doc, 't');
    t.setAttribute('xml:space', 'preserve');
    t.textContent = value;
    r.appendChild(t);
    return r;
  }

  /** Appends " value" to the paragraph whose text is `label` (e.g. "VENUE:"). */
  function fillLabel(doc, paragraphs, label, value) {
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i];
      if (textOf(p).replace(/\s+/g, ' ').trim() !== label) continue;
      var runs = kids(p, 'r');
      var last = runs[runs.length - 1];
      var rPr = last ? kids(last, 'rPr')[0] : null;
      p.appendChild(makeRun(doc, ' ' + value, rPr, 0));
      return true;
    }
    return false;
  }

  function setCell(doc, tc, value, halfPoints) {
    var ps = kids(tc, 'p');
    for (var i = 1; i < ps.length; i++) tc.removeChild(ps[i]);
    var p = ps[0];
    if (!p) { p = el(doc, 'p'); tc.appendChild(p); }
    var pPr = kids(p, 'pPr')[0];
    for (var n = p.firstChild; n;) { var next = n.nextSibling; if (n !== pPr) p.removeChild(n); n = next; }
    if (pPr) {
      // The no-accommodation template numbers rows with a Word list; we write plain numbers instead
      // so numbering survives LibreOffice and Google Docs too.
      kids(pPr, 'numPr').forEach(function (x) { pPr.removeChild(x); });
      kids(pPr, 'pStyle').forEach(function (x) { pPr.removeChild(x); });
      kids(pPr, 'ind').forEach(function (x) { pPr.removeChild(x); });
    }
    if (value) p.appendChild(makeRun(doc, value, pPr ? kids(pPr, 'rPr')[0] : null, halfPoints));
  }

  /** Writes the focal person's name, bold and underlined, on the first signature line ("Prepared by"). */
  function fillFocalPerson(doc, body, tbl, name) {
    var after = false;
    var ps = Array.prototype.slice.call(body.getElementsByTagNameNS(W, 'p'));
    for (var i = 0; i < ps.length; i++) {
      if (!after) { if (!insideTable(ps[i]) && ps[i].compareDocumentPosition(tbl) & 2) after = true; else continue; }
      var runs = kids(ps[i], 'r');
      for (var j = 0; j < runs.length; j++) {
        var t = kids(runs[j], 't')[0];
        if (!t || !/^_{10,}$/.test(t.textContent)) continue;
        var label = String(name).toUpperCase();
        var pad = Math.max(2, Math.round((t.textContent.length - label.length * 1.35) / 2));
        var sp = new Array(pad + 1).join('\u00a0');
        t.textContent = sp + label + sp;
        t.setAttribute('xml:space', 'preserve');
        var rPr = kids(runs[j], 'rPr')[0];
        if (!rPr) { rPr = el(doc, 'rPr'); runs[j].insertBefore(rPr, t); }
        if (!kids(rPr, 'b').length) rPr.appendChild(el(doc, 'b'));
        var u = kids(rPr, 'u')[0] || rPr.appendChild(el(doc, 'u'));
        u.setAttributeNS(W, 'w:val', 'single');
        return true;
      }
    }
    return false;
  }

  function keepRowTogether(doc, tr) {
    var trPr = kids(tr, 'trPr')[0];
    if (!trPr) { trPr = el(doc, 'trPr'); tr.insertBefore(trPr, tr.firstChild); }
    if (!kids(trPr, 'cantSplit').length) trPr.insertBefore(el(doc, 'cantSplit'), trPr.firstChild);
  }

  /**
   * data: { accommodation, title, venue, dateRange, dayDate, blankRows,
   *         rows: [{ name, division, sex, station, contact, timeIn, timeOut, checkIn, checkOut, room, travelAuthority }] }
   * deps (Node only): { JSZip, DOMParser, XMLSerializer }
   * Returns a Promise of the .docx as a Uint8Array (Node) or Blob (browser, deps.type = 'blob').
   */
  function build(template, data, deps) {
    deps = deps || {};
    var Zip = deps.JSZip || JSZip;
    var Parser = deps.DOMParser || DOMParser;
    var Serializer = deps.XMLSerializer || XMLSerializer;
    var kind = data.accommodation ? 'withAccommodation' : 'noAccommodation';
    var cols = COLUMNS[kind];
    var sizes = SIZES[kind];

    return Zip.loadAsync(template).then(function (zip) {
      return zip.file('word/document.xml').async('string').then(function (xml) {
        var doc = new Parser().parseFromString(xml, 'application/xml');
        var body = doc.getElementsByTagNameNS(W, 'body')[0];
        var allP = Array.prototype.slice.call(body.getElementsByTagNameNS(W, 'p')).filter(function (p) { return !insideTable(p); });

        fillLabel(doc, allP, 'ACTIVITY TITLE:', data.title || '');
        fillLabel(doc, allP, 'VENUE:', data.venue || '');
        fillLabel(doc, allP, 'DATE:', data.dateRange || '');

        var tbl = body.getElementsByTagNameNS(W, 'tbl')[0];
        var trs = kids(tbl, 'tr');
        // Repair: the no-accommodation template carries a stray empty cell with gridSpan="0" in its
        // second header row, which LibreOffice and Google Docs draw as a broken extra column.
        trs.forEach(function (tr) {
          kids(tr, 'tc').forEach(function (tc) {
            var tcPr = kids(tc, 'tcPr')[0];
            var span = tcPr && kids(tcPr, 'gridSpan')[0];
            if (span && span.getAttributeNS(W, 'val') === '0') tr.removeChild(tc);
          });
        });
        if (kids(trs[1], 'tc').length !== cols.length) {
          throw new Error('TEMPLATE_MISMATCH: expected ' + cols.length + ' columns for ' + kind);
        }
        if (WIDTHS[kind] && kids(kids(tbl, 'tblGrid')[0], 'gridCol').length === cols.length) {
          applyWidths(doc, tbl, WIDTHS[kind]);
        }
        kids(trs[0], 'tc').forEach(function (tc) {
          if (textOf(tc).trim() === 'DATE:') {
            var p = kids(tc, 'p')[0];
            var runs = kids(p, 'r');
            p.appendChild(makeRun(doc, ' ' + (data.dayDate || ''), kids(runs[runs.length - 1], 'rPr')[0], 0));
          }
        });

        var dataRows = trs.slice(2);
        var proto = (dataRows[1] || dataRows[0]).cloneNode(true);
        dataRows.forEach(function (tr) { tbl.removeChild(tr); });

        var rows = (data.rows || []).slice();
        var blank = Math.max(0, Math.min(200, Number(data.blankRows) || 0));
        var total = rows.length + blank;
        if (total === 0) total = 1;
        for (var i = 0; i < total; i++) {
          var tr = proto.cloneNode(true);
          stripIds(tr);
          keepRowTogether(doc, tr);
          var rec = rows[i] || null;
          kids(tr, 'tc').forEach(function (tc, c) {
            var field = cols[c];
            var v = '';
            if (field === 'no') v = String(i + 1);
            else if (rec && field) v = rec[field] == null ? '' : String(rec[field]);
            setCell(doc, tc, v, sizes[field] || sizes.def);
          });
          tbl.appendChild(tr);
        }

        if (data.focalPerson) fillFocalPerson(doc, body, tbl, data.focalPerson);

        zip.file('word/document.xml', new Serializer().serializeToString(doc));
        return zip.generateAsync({
          type: deps.type || 'uint8array',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          compression: 'DEFLATE'
        });
      });
    });
  }

  return { build: build, COLUMNS: COLUMNS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = NQMSDocx;
