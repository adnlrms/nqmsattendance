/*
 * In-memory store with the same interface as the Apps Script Sheet store.
 * Used by demo mode in the browser (persisted to localStorage) and by the Node tests.
 * `persist` is optional: { load() -> {workshops, attendance} | null, save(state) }.
 */
var NQMSMemoryStore = function (persist) {
  'use strict';
  var state = (persist && persist.load()) || { workshops: [], attendance: [] };
  function save() { if (persist) persist.save(state); }
  function copy(o) { return o ? JSON.parse(JSON.stringify(o)) : null; }
  function upsert(list, obj) {
    for (var i = 0; i < list.length; i++) if (list[i].id === obj.id) { list[i] = copy(obj); save(); return; }
    list.push(copy(obj)); save();
  }
  return {
    getWorkshops: function () { return state.workshops.map(copy); },
    getWorkshop: function (id) { return copy(state.workshops.filter(function (w) { return w.id === id; })[0]); },
    putWorkshop: function (w) { upsert(state.workshops, w); },
    getAttendance: function (workshopId, date) {
      return state.attendance.filter(function (r) {
        return r.workshopId === workshopId && (!date || r.date === date);
      }).map(copy);
    },
    getAllAttendance: function () { return state.attendance.map(copy); },
    getAttendanceById: function (id) { return copy(state.attendance.filter(function (r) { return r.id === id; })[0]); },
    findAttendance: function (workshopId, date, key) {
      return copy(state.attendance.filter(function (r) {
        return r.workshopId === workshopId && r.date === date && r.nameKey === key;
      })[0]);
    },
    countAttendance: function () {
      var out = {};
      state.attendance.forEach(function (r) {
        out[r.workshopId] = out[r.workshopId] || {};
        out[r.workshopId][r.date] = (out[r.workshopId][r.date] || 0) + 1;
      });
      return out;
    },
    putAttendance: function (a) { upsert(state.attendance, a); },
    putAttendanceMany: function (list) {
      var saveNow = save; save = function () {};
      try { list.forEach(function (a) { upsert(state.attendance, a); }); } finally { save = saveNow; }
      save();
    },
    deleteWorkshop: function (id) {
      var before = state.attendance.length;
      state.workshops = state.workshops.filter(function (w) { return w.id !== id; });
      state.attendance = state.attendance.filter(function (r) { return r.workshopId !== id; });
      save();
      return before - state.attendance.length;
    },
    deleteAttendance: function (id) {
      state.attendance = state.attendance.filter(function (r) { return r.id !== id; }); save();
    },
    withLock: function (fn) { return fn(); }
  };
};

if (typeof module !== 'undefined' && module.exports) module.exports = NQMSMemoryStore;
