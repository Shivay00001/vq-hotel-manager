/* ============================================================
   VQ Hotel Manager — small-hotel PMS (front desk, offline-first)
   Single-file logic. localStorage persistence in browser.
   Core logic is DOM-free so it can be unit-tested in Node.
   ============================================================ */
(function () {
'use strict';

/* ---------------- storage ---------------- */
var hasLS = (typeof localStorage !== 'undefined');
var memStore = {};
var store = {
  get: function (k) { return hasLS ? localStorage.getItem(k) : (Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null); },
  set: function (k, v) { if (hasLS) localStorage.setItem(k, v); else memStore[k] = String(v); },
  del: function (k) { if (hasLS) localStorage.removeItem(k); else delete memStore[k]; }
};
var LS_KEY = 'vq-hotel-manager-v1';

function defaultState() {
  return {
    settings: { propertyName: 'My Hotel', gstPct: 12, weekendDays: [5, 6] }, // Fri+Sat = weekend nights
    roomTypes: [],   // {id,name,baseRate,weekendRate,extraBedCharge,seasons:[{name,start:'MM-DD',end:'MM-DD',rate}]}
    rooms: [],       // {id,number,typeId,status:'available'|'occupied'|'dirty'|'blocked'|'out_of_order'}
    guests: [],      // {id,name,phone,email,idType,idNumber,notes,createdAt}
    bookings: [],    // {id,guestId,roomId,checkIn,checkOut,partySize,idType,idNumber,status,rates:[{date,rate,kind}],extras:[{label,amount}],discount,notes,createdAt}
    invoices: [],    // {id,no,bookingId,guestId,roomId,lines,subtotal,extrasTotal,discount,gstPct,gst,total,issuedAt}
    seq: { roomType: 1, room: 1, guest: 1, booking: 1, invoice: 1 }
  };
}
var state = defaultState();

function save() { store.set(LS_KEY, JSON.stringify(state)); }
function load() {
  try {
    var raw = store.get(LS_KEY);
    if (raw) { state = JSON.parse(raw); ensureSeq(); return; }
  } catch (e) { /* corrupted -> reseed */ }
  state = defaultState(); save();
}
function ensureSeq() {
  state.seq = state.seq || {};
  ['roomType','room','guest','booking','invoice'].forEach(function (k) { if (!state.seq[k]) state.seq[k] = 1; });
}
function reset() { state = defaultState(); save(); }

/* ---------------- utils ---------------- */
function uid(prefix) { var n = state.seq[prefix] || 1; state.seq[prefix] = n + 1; return prefix + '-' + n; }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function toStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function parseD(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDays(s, n) { var d = parseD(s); d.setDate(d.getDate() + n); return toStr(d); }
function diffDays(a, b) { return Math.round((parseD(b) - parseD(a)) / 86400000); }
function bookingNights(ci, co) { var out = [], d = ci; while (d < co) { out.push(d); d = addDays(d, 1); } return out; }
function todayStr() { return toStr(new Date()); }
function round2(n) { return Math.round(n * 100) / 100; }
function fmtMoney(n, dec) {
  n = +n || 0;
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: dec == null ? 0 : dec, maximumFractionDigits: dec == null ? 0 : dec });
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function fmtDate(s) {
  var d = parseD(s);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtDateShort(s) {
  var d = parseD(s);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/* ---------------- lookups ---------------- */
function getRoom(id) { return state.rooms.find(function (r) { return r.id === id; }) || null; }
function getType(id) { return state.roomTypes.find(function (t) { return t.id === id; }) || null; }
function getGuest(id) { return state.guests.find(function (g) { return g.id === id; }) || null; }
function getBooking(id) { return state.bookings.find(function (b) { return b.id === id; }) || null; }
function roomLabel(r) { var t = getType(r.typeId); return 'Room ' + r.number + (t ? ' · ' + t.name : ''); }

/* ---------------- rooms & tariffs ---------------- */
function addRoomType(o) {
  if (!o || !o.name) return { ok: false, error: 'Room type name is required.' };
  var t = {
    id: uid('roomType'), name: String(o.name).trim(),
    baseRate: +o.baseRate || 0, weekendRate: +o.weekendRate || 0,
    extraBedCharge: +o.extraBedCharge || 0,
    seasons: Array.isArray(o.seasons) ? o.seasons : []
  };
  state.roomTypes.push(t); save();
  return { ok: true, type: t };
}
function updateRoomType(id, o) {
  var t = getType(id); if (!t) return { ok: false, error: 'Room type not found.' };
  if (o.name) t.name = String(o.name).trim();
  if (o.baseRate != null) t.baseRate = +o.baseRate || 0;
  if (o.weekendRate != null) t.weekendRate = +o.weekendRate || 0;
  if (o.extraBedCharge != null) t.extraBedCharge = +o.extraBedCharge || 0;
  if (Array.isArray(o.seasons)) t.seasons = o.seasons;
  save(); return { ok: true, type: t };
}
function addRoom(number, typeId) {
  number = String(number).trim();
  if (!number) return { ok: false, error: 'Room number is required.' };
  if (!getType(typeId)) return { ok: false, error: 'Room type not found.' };
  if (state.rooms.some(function (r) { return String(r.number) === number; }))
    return { ok: false, error: 'Room ' + number + ' already exists.' };
  var r = { id: uid('room'), number: number, typeId: typeId, status: 'available' };
  state.rooms.push(r); save();
  return { ok: true, room: r };
}
function setRoomStatus(roomId, status) {
  var r = getRoom(roomId); if (!r) return { ok: false, error: 'Room not found.' };
  var valid = ['available', 'occupied', 'dirty', 'blocked', 'out_of_order'];
  if (valid.indexOf(status) < 0) return { ok: false, error: 'Invalid status.' };
  if (status === 'occupied') {
    var inhouse = state.bookings.some(function (b) { return b.roomId === roomId && b.status === 'checked_in'; });
    if (!inhouse) return { ok: false, error: 'Only check-in can mark a room occupied.' };
  }
  r.status = status; save();
  return { ok: true, room: r };
}

/* season match: start/end are 'MM-DD'; supports wrap-around seasons (e.g. 12-20 -> 01-05) */
function seasonRateFor(type, dateStr) {
  var md = String(dateStr).slice(5);
  for (var i = 0; i < (type.seasons || []).length; i++) {
    var s = type.seasons[i];
    if (!s.start || !s.end || !(+s.rate > 0)) continue;
    var inSeason = (s.start <= s.end) ? (md >= s.start && md <= s.end) : (md >= s.start || md <= s.end);
    if (inSeason) return +s.rate;
  }
  return null;
}
/* Automatic tariff selection: season > weekend > weekday(base) */
function tariffFor(typeId, dateStr) {
  var t = getType(typeId); if (!t) return { rate: 0, kind: 'none' };
  var sr = seasonRateFor(t, dateStr);
  if (sr != null) return { rate: sr, kind: 'season' };
  var dow = parseD(dateStr).getDay();
  if (state.settings.weekendDays.indexOf(dow) >= 0 && t.weekendRate > 0)
    return { rate: t.weekendRate, kind: 'weekend' };
  return { rate: t.baseRate, kind: 'weekday' };
}
function roomNightRates(roomId, ci, co) {
  var r = getRoom(roomId); if (!r) return [];
  return bookingNights(ci, co).map(function (d) {
    var t = tariffFor(r.typeId, d);
    return { date: d, rate: t.rate, kind: t.kind };
  });
}

/* ---------------- guests ---------------- */
function findOrCreateGuest(g) {
  g = g || {};
  var phone = String(g.phone || '').trim();
  var name = String(g.name || '').trim();
  if (!name) return { ok: false, error: 'Guest name is required.' };
  var existing = null;
  if (phone) existing = state.guests.find(function (x) { return x.phone === phone; });
  if (!existing) existing = state.guests.find(function (x) { return x.name.toLowerCase() === name.toLowerCase(); });
  if (existing) {
    if (g.email && !existing.email) existing.email = g.email;
    if (g.idType && !existing.idType) existing.idType = g.idType;
    if (g.idNumber && !existing.idNumber) existing.idNumber = g.idNumber;
    save();
    return { ok: true, guest: existing, repeat: true };
  }
  var ng = {
    id: uid('guest'), name: name, phone: phone, email: String(g.email || '').trim(),
    idType: String(g.idType || '').trim(), idNumber: String(g.idNumber || '').trim(),
    notes: String(g.notes || '').trim(), createdAt: todayStr()
  };
  state.guests.push(ng); save();
  return { ok: true, guest: ng, repeat: false };
}
function findGuest(q) {
  q = String(q || '').trim().toLowerCase(); if (!q) return [];
  return state.guests.filter(function (g) {
    return g.name.toLowerCase().indexOf(q) >= 0 || (g.phone || '').indexOf(q) >= 0 || (g.email || '').toLowerCase().indexOf(q) >= 0;
  });
}
function guestBookings(guestId) {
  return state.bookings.filter(function (b) { return b.guestId === guestId && b.status !== 'cancelled'; })
    .sort(function (a, b) { return a.checkIn < b.checkIn ? -1 : 1; });
}
function guestStats(guestId) {
  var done = guestBookings(guestId).filter(function (b) { return b.status === 'checked_out'; });
  var spent = 0;
  done.forEach(function (b) {
    var inv = state.invoices.find(function (i) { return i.bookingId === b.id; });
    if (inv) spent += inv.total;
  });
  return { stays: done.length, spent: round2(spent) };
}

/* ---------------- bookings + overbooking guard ---------------- */
var ACTIVE_BOOKING = ['reserved', 'checked_in'];
function overlaps(roomId, ci, co, excludeId) {
  return state.bookings.some(function (b) {
    if (b.id === excludeId || b.roomId !== roomId) return false;
    if (ACTIVE_BOOKING.indexOf(b.status) < 0) return false;
    return ci < b.checkOut && co > b.checkIn; // [ci, co) vs [b.checkIn, b.checkOut)
  });
}
function createBooking(o) {
  o = o || {};
  var room = getRoom(o.roomId);
  if (!room) return { ok: false, error: 'Room not found.' };
  if (room.status === 'blocked') return { ok: false, error: 'Room ' + room.number + ' is blocked.' };
  if (room.status === 'out_of_order') return { ok: false, error: 'Room ' + room.number + ' is out of order.' };
  var ci = String(o.checkIn || ''), co = String(o.checkOut || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ci) || !/^\d{4}-\d{2}-\d{2}$/.test(co))
    return { ok: false, error: 'Check-in and check-out dates are required.' };
  if (!(co > ci)) return { ok: false, error: 'Check-out must be after check-in.' };
  if (overlaps(room.id, ci, co, null))
    return { ok: false, error: 'Overbooking blocked: Room ' + room.number + ' is already booked for those dates.' };

  var guestRes;
  if (o.guestId) {
    var g = getGuest(o.guestId);
    if (!g) return { ok: false, error: 'Guest not found.' };
    guestRes = { ok: true, guest: g, repeat: guestStats(g.id).stays > 0 };
  } else {
    guestRes = findOrCreateGuest(o.guest || {});
    if (!guestRes.ok) return guestRes;
  }
  var rates = roomNightRates(room.id, ci, co);
  var b = {
    id: uid('booking'), guestId: guestRes.guest.id, roomId: room.id,
    checkIn: ci, checkOut: co,
    partySize: +o.partySize || 1,
    idType: String(o.idType || guestRes.guest.idType || '').trim(),
    idNumber: String(o.idNumber || guestRes.guest.idNumber || '').trim(),
    status: 'reserved', rates: rates,
    extras: Array.isArray(o.extras) ? o.extras : [],
    discount: +o.discount || 0,
    notes: String(o.notes || '').trim(),
    createdAt: todayStr()
  };
  state.bookings.push(b); save();
  return { ok: true, booking: b, repeatGuest: guestRes.repeat };
}
function cancelBooking(bookingId) {
  var b = getBooking(bookingId); if (!b) return { ok: false, error: 'Booking not found.' };
  if (b.status === 'checked_out') return { ok: false, error: 'Already checked out.' };
  if (b.status === 'checked_in') return { ok: false, error: 'Check out first; cannot cancel an in-house stay.' };
  b.status = 'cancelled'; save();
  return { ok: true, booking: b };
}
function checkIn(bookingId) {
  var b = getBooking(bookingId); if (!b) return { ok: false, error: 'Booking not found.' };
  if (b.status !== 'reserved') return { ok: false, error: 'Only reserved bookings can be checked in.' };
  var room = getRoom(b.roomId);
  if (!room || room.status === 'blocked' || room.status === 'out_of_order')
    return { ok: false, error: 'Room ' + (room ? room.number : '?') + ' is not available for check-in.' };
  if (room.status === 'occupied')
    return { ok: false, error: 'Room ' + room.number + ' is already occupied.' };
  b.status = 'checked_in';
  room.status = 'occupied';
  save();
  return { ok: true, booking: b, room: room };
}

/* ---------------- billing / invoice ---------------- */
function bookingRoomTotal(b) { return round2(b.rates.reduce(function (a, x) { return a + (+x.rate || 0); }, 0)); }
function extrasTotal(b) { return round2((b.extras || []).reduce(function (a, x) { return a + (+x.amount || 0); }, 0)); }
function defaultGstPct(booking) {
  var mx = Math.max.apply(null, booking.rates.map(function (r) { return +r.rate || 0; }).concat([0]));
  return mx > 7500 ? 18 : 12; // India hotel GST slab: ≤₹7,500 → 12%, above → 18%
}
function makeInvoice(bookingId, opts) {
  opts = opts || {};
  var b = getBooking(bookingId); if (!b) return { ok: false, error: 'Booking not found.' };
  if (opts.extras) b.extras = opts.extras;
  if (opts.discount != null) b.discount = +opts.discount || 0;
  var roomTotal = bookingRoomTotal(b);
  var exTotal = extrasTotal(b);
  var subtotal = round2(roomTotal + exTotal - b.discount);
  if (subtotal < 0) subtotal = 0;
  var gstPct = opts.gstPct != null ? +opts.gstPct : (state.settings.gstPct || defaultGstPct(b));
  var gst = round2(subtotal * gstPct / 100);
  var total = round2(subtotal + gst);
  var no = 'INV-' + String(state.seq.invoice).padStart(4, '0');
  var lines = b.rates.map(function (r) {
    var rm = getRoom(b.roomId);
    return { label: 'Room ' + (rm ? rm.number : '?') + ' — ' + fmtDateShort(r.date) + ' (' + r.kind + ')', amount: round2(+r.rate || 0) };
  });
  (b.extras || []).forEach(function (x) { lines.push({ label: String(x.label), amount: round2(+x.amount || 0) }); });
  if (b.discount > 0) lines.push({ label: 'Discount', amount: -round2(b.discount) });
  var inv = {
    id: uid('invoice'), no: no, bookingId: b.id, guestId: b.guestId, roomId: b.roomId,
    lines: lines, subtotal: subtotal, extrasTotal: exTotal, discount: round2(b.discount),
    gstPct: gstPct, gst: gst, total: total, issuedAt: todayStr()
  };
  state.invoices.push(inv); save();
  return { ok: true, invoice: inv };
}
function checkOut(bookingId, opts) {
  var b = getBooking(bookingId); if (!b) return { ok: false, error: 'Booking not found.' };
  if (b.status !== 'checked_in') return { ok: false, error: 'Only in-house bookings can be checked out.' };
  var invRes = makeInvoice(bookingId, opts || {});
  if (!invRes.ok) return invRes;
  b.status = 'checked_out';
  var room = getRoom(b.roomId);
  if (room) room.status = 'dirty'; // housekeeping must flip dirty -> clean
  save();
  return { ok: true, booking: b, room: room, invoice: invRes.invoice };
}

/* ---------------- occupancy report ---------------- */
/* Revenue: room-night revenue from overlapping nights + extras/discount
   counted in full when the stay checked out inside the period. */
function occupancyReport(start, end) {
  var days = diffDays(start, end);
  var rooms = state.rooms.filter(function (r) { return r.status !== 'out_of_order'; });
  var roomCount = rooms.length;
  var sold = 0, rev = 0;
  var byType = {};
  state.roomTypes.forEach(function (t) { byType[t.id] = { name: t.name, sold: 0, rev: 0 }; });
  state.bookings.forEach(function (b) {
    if (b.status !== 'checked_in' && b.status !== 'checked_out') return;
    var rm = getRoom(b.roomId); if (!rm || rm.status === 'out_of_order') return;
    b.rates.forEach(function (r) {
      if (r.date >= start && r.date < end) {
        sold++;
        rev += +r.rate || 0;
        var bt = byType[rm.typeId];
        if (bt) { bt.sold++; bt.rev += +r.rate || 0; }
      }
    });
    if (b.status === 'checked_out' && b.checkOut >= start && b.checkOut <= end) {
      rev += extrasTotal(b) - (+b.discount || 0);
    }
  });
  rev = round2(rev);
  var availNights = roomCount * days;
  var occupancyPct = availNights > 0 ? round2(sold / availNights * 100) : 0;
  var adr = sold > 0 ? round2(rev / sold) : 0;
  var revpar = availNights > 0 ? round2(rev / availNights) : 0;
  var byTypeArr = Object.keys(byType).map(function (k) {
    var t = byType[k];
    return { typeId: k, name: t.name, sold: t.sold, rev: round2(t.rev), adr: t.sold ? round2(t.rev / t.sold) : 0 };
  });
  return {
    start: start, end: end, days: days, rooms: roomCount,
    soldNights: sold, availableNights: availNights,
    occupancyPct: occupancyPct, revenue: rev, adr: adr, revpar: revpar,
    byType: byTypeArr
  };
}

/* ---------------- public API ---------------- */
var Hotel = {
  load: load, save: save, reset: reset,
  state: function () { return state; },
  getRoom: getRoom, getType: getType, getGuest: getGuest, getBooking: getBooking, roomLabel: roomLabel,
  addRoomType: addRoomType, updateRoomType: updateRoomType, addRoom: addRoom, setRoomStatus: setRoomStatus,
  tariffFor: tariffFor, seasonRateFor: seasonRateFor, roomNightRates: roomNightRates,
  findOrCreateGuest: findOrCreateGuest, findGuest: findGuest, guestBookings: guestBookings, guestStats: guestStats,
  overlaps: overlaps, createBooking: createBooking, cancelBooking: cancelBooking,
  checkIn: checkIn, checkOut: checkOut, makeInvoice: makeInvoice,
  bookingRoomTotal: bookingRoomTotal, extrasTotal: extrasTotal, defaultGstPct: defaultGstPct,
  occupancyReport: occupancyReport,
  bookingNights: bookingNights, todayStr: todayStr, fmtMoney: fmtMoney, fmtDate: fmtDate, fmtDateShort: fmtDateShort, esc: esc
};

if (typeof module !== 'undefined' && module.exports) { module.exports = Hotel; }
else { this.Hotel = Hotel; }

/* ============================ UI (browser only) ============================ */
if (typeof document === 'undefined') return;

var STATUS = {
  available:    { label: 'Available',    cls: 'st-available' },
  occupied:     { label: 'Occupied',     cls: 'st-occupied' },
  dirty:        { label: 'Dirty',        cls: 'st-dirty' },
  blocked:      { label: 'Blocked',      cls: 'st-blocked' },
  out_of_order: { label: 'Out of order', cls: 'st-ooo' }
};
var BK_STATUS = { reserved: 'Reserved', checked_in: 'In-house', checked_out: 'Checked out', cancelled: 'Cancelled' };

var view = 'dashboard';
var calCursor = (function () { var t = Hotel.todayStr().slice(0, 7); return t; })(); // YYYY-MM
var repStart = Hotel.todayStr(), repEnd = Hotel.todayStr();

function el(id) { return document.getElementById(id); }
function toast(msg, isErr) {
  var t = el('toast'); t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(t._h); t._h = setTimeout(function () { t.className = 'toast'; }, 2600);
}

/* ---------- modal ---------- */
function openModal(html) {
  var root = el('modal-root');
  root.innerHTML = '<div class="modal-back" onclick="if(event.target===this)closeModal()"><div class="modal">' + html + '</div></div>';
}
function closeModal() { el('modal-root').innerHTML = ''; }

/* ---------- shell ---------- */
function render() {
  var tabs = [
    ['dashboard', '🏠 Dashboard'], ['calendar', '📅 Bookings'], ['frontdesk', '🛎 Front Desk'],
    ['reports', '📊 Reports'], ['rooms', '🛏 Rooms & Tariffs'], ['guests', '👥 Guests']
  ];
  var nav = tabs.map(function (t) {
    return '<button class="tab' + (view === t[0] ? ' active' : '') + '" onclick="go(\'' + t[0] + '\')">' + t[1] + '</button>';
  }).join('');
  el('topnav').innerHTML = nav;
  el('propname').textContent = Hotel.state().settings.propertyName || 'My Hotel';
  var fn = { dashboard: vDashboard, calendar: vCalendar, frontdesk: vFrontdesk, reports: vReports, rooms: vRooms, guests: vGuests }[view];
  el('view').innerHTML = '';
  fn(el('view'));
}
function go(v) { view = v; render(); }

/* ---------- DASHBOARD: room status board ---------- */
function vDashboard(root) {
  var s = Hotel.state();
  var counts = {};
  Object.keys(STATUS).forEach(function (k) { counts[k] = 0; });
  s.rooms.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });
  var cards = s.rooms.map(function (r) {
    var st = STATUS[r.status] || STATUS.available;
    var inhouse = Hotel.state().bookings.find(function (b) { return b.roomId === r.id && b.status === 'checked_in'; });
    var gname = inhouse ? esc((Hotel.getGuest(inhouse.guestId) || {}).name || '') : '';
    var acts = '';
    if (r.status === 'available') {
      acts = '<button class="btn sm" onclick="roomCheckinPick(\'' + r.id + '\')">Check-in…</button>' +
             '<button class="btn sm ghost" onclick="roomSet(\'' + r.id + '\',\'blocked\')">Block</button>' +
             '<button class="btn sm ghost" onclick="roomSet(\'' + r.id + '\',\'out_of_order\')">Out of order</button>';
    } else if (r.status === 'occupied') {
      acts = '<button class="btn sm primary" onclick="quickCheckout(\'' + inhouse.id + '\')">Check-out</button>';
    } else if (r.status === 'dirty') {
      acts = '<button class="btn sm primary" onclick="roomSet(\'' + r.id + '\',\'available\')">🧹 Mark clean</button>' +
             '<button class="btn sm ghost" onclick="roomSet(\'' + r.id + '\',\'blocked\')">Block</button>';
    } else if (r.status === 'blocked') {
      acts = '<button class="btn sm" onclick="roomSet(\'' + r.id + '\',\'available\')">Unblock</button>';
    } else if (r.status === 'out_of_order') {
      acts = '<button class="btn sm" onclick="roomSet(\'' + r.id + '\',\'available\')">Back to service</button>';
    }
    var t = Hotel.getType(r.typeId);
    return '<div class="room-card ' + st.cls + '">' +
      '<div class="rc-top"><span class="rc-num">' + esc(r.number) + '</span>' +
      '<span class="chip ' + st.cls + '">' + st.label + '</span></div>' +
      '<div class="rc-type">' + esc(t ? t.name : '') + (gname ? ' · <b>' + gname + '</b>' : '') + '</div>' +
      '<div class="rc-acts">' + acts + '</div></div>';
  }).join('');
  var legend = Object.keys(STATUS).map(function (k) {
    return '<span class="chip ' + STATUS[k].cls + '">' + STATUS[k].label + ': ' + (counts[k] || 0) + '</span>';
  }).join(' ');
  var today = Hotel.todayStr();
  var arr = s.bookings.filter(function (b) { return b.status === 'reserved' && b.checkIn <= today; }).length;
  var dep = s.bookings.filter(function (b) { return b.status === 'checked_in' && b.checkOut <= today; }).length;
  root.innerHTML =
    '<div class="pagehead"><h2>Room Status Board</h2>' +
    '<div class="head-actions"><button class="btn primary" onclick="openBookingModal()">+ New booking</button></div></div>' +
    '<div class="kpis">' +
      '<div class="kpi"><div class="kpi-v">' + arr + '</div><div class="kpi-l">Arrivals due</div></div>' +
      '<div class="kpi"><div class="kpi-v">' + dep + '</div><div class="kpi-l">Departures due</div></div>' +
      '<div class="kpi"><div class="kpi-v">' + (counts.occupied || 0) + ' / ' + s.rooms.length + '</div><div class="kpi-l">Occupied now</div></div>' +
      '<div class="kpi"><div class="kpi-v">' + (counts.dirty || 0) + '</div><div class="kpi-l">Dirty — needs housekeeping</div></div>' +
    '</div>' +
    '<div class="legend">' + legend + '</div>' +
    (s.rooms.length ? '<div class="room-grid">' + cards + '</div>'
      : '<div class="empty">No rooms yet. Go to <b>Rooms &amp; Tariffs</b> to add rooms.</div>');
}
function roomSet(roomId, status) {
  var r = Hotel.setRoomStatus(roomId, status);
  if (!r.ok) { toast(r.error, true); return; }
  toast('Room ' + r.room.number + ' → ' + STATUS[status].label);
  render();
}
function roomCheckinPick(roomId) {
  var s = Hotel.state();
  var cands = s.bookings.filter(function (b) { return b.roomId === roomId && b.status === 'reserved'; });
  if (!cands.length) { toast('No reserved booking for this room. Create a booking first.', true); return; }
  var opts = cands.map(function (b) {
    var g = Hotel.getGuest(b.guestId) || {};
    return '<button class="listrow" onclick="doCheckIn(\'' + b.id + '\')">' +
      '<b>' + esc(g.name || '?') + '</b> · ' + Hotel.fmtDateShort(b.checkIn) + ' → ' + Hotel.fmtDateShort(b.checkOut) + '</button>';
  }).join('');
  openModal('<h3>Check in — Room ' + esc(Hotel.getRoom(roomId).number) + '</h3><p class="muted">Pick the reservation:</p>' + opts +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Cancel</button></div>');
}
function doCheckIn(bookingId) {
  var r = Hotel.checkIn(bookingId);
  closeModal();
  if (!r.ok) { toast(r.error, true); return; }
  toast('Checked in — Room ' + r.room.number + ' is now Occupied');
  render();
}
function quickCheckout(bookingId) { openCheckoutModal(bookingId); }

/* ---------- BOOKING MODAL ---------- */
function openBookingModal(pref) {
  pref = pref || {};
  var s = Hotel.state();
  var roomOpts = s.rooms
    .filter(function (r) { return r.status !== 'out_of_order'; })
    .map(function (r) {
      var t = Hotel.getType(r.typeId);
      return '<option value="' + r.id + '"' + (pref.roomId === r.id ? ' selected' : '') + '>' +
        esc('Room ' + r.number + ' · ' + (t ? t.name : '') + ' (' + (STATUS[r.status] || {}).label + ')') + '</option>';
    }).join('');
  var today = Hotel.todayStr();
  openModal(
    '<h3>New booking</h3>' +
    '<div class="form">' +
    '<label>Guest name*<input id="bk-name" placeholder="Full name" oninput="guestAutofill(this.value)"></label>' +
    '<div id="guest-hint" class="hint"></div>' +
    '<div class="frow"><label>Phone<input id="bk-phone" placeholder="+91 …"></label>' +
    '<label>Email<input id="bk-email" placeholder="guest@mail.com"></label></div>' +
    '<div class="frow"><label>ID type<select id="bk-idtype"><option value="">—</option><option>Aadhaar</option><option>Passport</option><option>Driving Licence</option><option>Voter ID</option><option>PAN</option></select></label>' +
    '<label>ID number<input id="bk-idnum" placeholder="ID number"></label>' +
    '<label>Party size<input id="bk-party" type="number" min="1" value="2"></label></div>' +
    '<div class="frow"><label>Room*<select id="bk-room">' + roomOpts + '</select></label></div>' +
    '<div class="frow"><label>Check-in*<input id="bk-ci" type="date" value="' + (pref.checkIn || today) + '" onchange="bkRatePreview()"></label>' +
    '<label>Check-out*<input id="bk-co" type="date" value="' + (pref.checkOut || '') + '" onchange="bkRatePreview()"></label></div>' +
    '<div id="rate-preview" class="rateprev"></div>' +
    '<label>Notes<textarea id="bk-notes" rows="2" placeholder="Requests, preferences…"></textarea></label>' +
    '</div>' +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Cancel</button>' +
    '<button class="btn primary" onclick="submitBooking()">Create booking</button></div>'
  );
  bkRatePreview();
}
function bkRatePreview() {
  var roomId = el('bk-room').value, ci = el('bk-ci').value, co = el('bk-co').value;
  var box = el('rate-preview');
  if (!roomId || !ci || !co || !(co > ci)) { box.innerHTML = ''; return; }
  var rates = Hotel.roomNightRates(roomId, ci, co);
  var tot = rates.reduce(function (a, r) { return a + r.rate; }, 0);
  box.innerHTML = rates.map(function (r) {
    return '<span class="rline">' + Hotel.fmtDateShort(r.date) + ': <b>' + Hotel.fmtMoney(r.rate) + '</b> <i>' + r.kind + '</i></span>';
  }).join('') + '<div class="rtotal">' + rates.length + ' night(s) · Total ' + Hotel.fmtMoney(tot) + ' <span class="muted">(tariff auto-applied)</span></div>';
}
function guestAutofill(q) {
  var box = el('guest-hint'); if (!box) return;
  q = String(q || '').trim();
  if (q.length < 2) { box.innerHTML = ''; return; }
  var hits = Hotel.findGuest(q).slice(0, 4);
  if (!hits.length) { box.innerHTML = '<span class="muted">New guest</span>'; return; }
  box.innerHTML = hits.map(function (g) {
    var st = Hotel.guestStats(g.id);
    var tag = st.stays > 0 ? ' <span class="chip st-occupied">↻ repeat · ' + st.stays + ' stay(s)</span>' : '';
    return '<button class="hintrow" onclick="pickGuest(\'' + g.id + '\')"><b>' + esc(g.name) + '</b> ' + esc(g.phone || '') + tag + '</button>';
  }).join('');
}
function pickGuest(gid) {
  var g = Hotel.getGuest(gid); if (!g) return;
  el('bk-name').value = g.name; el('bk-phone').value = g.phone || ''; el('bk-email').value = g.email || '';
  el('bk-idtype').value = g.idType || ''; el('bk-idnum').value = g.idNumber || '';
  el('guest-hint').innerHTML = '<span class="muted">Loaded past guest — details auto-filled.</span>';
}
function submitBooking() {
  var o = {
    roomId: el('bk-room').value,
    guest: { name: el('bk-name').value, phone: el('bk-phone').value, email: el('bk-email').value, idType: el('bk-idtype').value, idNumber: el('bk-idnum').value },
    checkIn: el('bk-ci').value, checkOut: el('bk-co').value,
    partySize: el('bk-party').value, notes: el('bk-notes').value
  };
  var r = Hotel.createBooking(o);
  if (!r.ok) { toast(r.error, true); return; }
  closeModal();
  toast('Booking created: Room ' + Hotel.getRoom(r.booking.roomId).number + ' · ' + Hotel.fmtMoney(Hotel.bookingRoomTotal(r.booking)) + (r.repeatGuest ? ' · ↻ repeat guest' : ''));
  render();
}
function openBookingDetail(bookingId) {
  var b = Hotel.getBooking(bookingId); if (!b) return;
  var g = Hotel.getGuest(b.guestId) || {};
  var r = Hotel.getRoom(b.roomId) || {};
  var st = Hotel.guestStats(g.id);
  var lines = b.rates.map(function (x) {
    return '<div class="fline"><span>' + Hotel.fmtDateShort(x.date) + ' <i>' + x.kind + '</i></span><b>' + Hotel.fmtMoney(x.rate) + '</b></div>';
  }).join('');
  var acts = '';
  if (b.status === 'reserved') acts = '<button class="btn primary" onclick="doCheckIn(\'' + b.id + '\')">Check in</button><button class="btn ghost" onclick="doCancel(\'' + b.id + '\')">Cancel booking</button>';
  else if (b.status === 'checked_in') acts = '<button class="btn primary" onclick="openCheckoutModal(\'' + b.id + '\')">Check out &amp; bill</button>';
  openModal(
    '<h3>Booking — ' + esc(g.name || '?') + '</h3>' +
    '<div class="kv"><span>Room</span><b>' + esc(r.number || '?') + '</b></div>' +
    '<div class="kv"><span>Dates</span><b>' + Hotel.fmtDate(b.checkIn) + ' → ' + Hotel.fmtDate(b.checkOut) + ' (' + b.rates.length + ' nights)</b></div>' +
    '<div class="kv"><span>Status</span><b>' + (BK_STATUS[b.status] || b.status) + '</b></div>' +
    '<div class="kv"><span>Guest</span><b>' + esc(g.name || '') + (st.stays ? ' <span class="chip st-occupied">↻ repeat · ' + st.stays + ' past stay(s)</span>' : '') + '</b></div>' +
    '<div class="kv"><span>Phone</span><b>' + esc(g.phone || '—') + '</b></div>' +
    '<div class="kv"><span>ID</span><b>' + esc((b.idType || '') + (b.idNumber ? ' · ' + b.idNumber : '')) + '</b></div>' +
    '<div class="kv"><span>Party</span><b>' + b.partySize + '</b></div>' +
    (b.notes ? '<div class="kv"><span>Notes</span><b>' + esc(b.notes) + '</b></div>' : '') +
    '<h4>Room charges</h4><div class="folio">' + lines + '</div>' +
    '<div class="fline total"><span>Total</span><b>' + Hotel.fmtMoney(Hotel.bookingRoomTotal(b)) + '</b></div>' +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Close</button>' + acts + '</div>'
  );
}
function doCancel(bookingId) {
  var r = Hotel.cancelBooking(bookingId);
  closeModal();
  if (!r.ok) { toast(r.error, true); return; }
  toast('Booking cancelled'); render();
}

/* ---------- CALENDAR GRID ---------- */
function vCalendar(root) {
  var ym = calCursor.split('-'), y = +ym[0], m = +ym[1];
  var daysInMonth = new Date(y, m, 0).getDate();
  var monthLabel = new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  var s = Hotel.state();
  var today = Hotel.todayStr();
  var head = '<tr><th class="rc">Room</th>';
  for (var d = 1; d <= daysInMonth; d++) {
    var ds = y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
    var dow = new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'narrow' });
    head += '<th class="dc' + (ds === today ? ' today' : '') + '"><span>' + d + '</span><i>' + dow + '</i></th>';
  }
  head += '</tr>';
  var rows = s.rooms.map(function (r) {
    var cells = '';
    for (var d2 = 1; d2 <= daysInMonth; d2++) {
      var ds2 = y + '-' + (m < 10 ? '0' : '') + m + '-' + (d2 < 10 ? '0' : '') + d2;
      var bk = s.bookings.find(function (b) {
        return b.roomId === r.id && (b.status === 'reserved' || b.status === 'checked_in') && ds2 >= b.checkIn && ds2 < b.checkOut;
      });
      var cls = 'free', title = 'Free — click to book', inner = '';
      if (r.status === 'out_of_order') { cls = 'ooo'; title = 'Out of order'; }
      else if (r.status === 'blocked') { cls = 'blk'; title = 'Blocked'; }
      else if (bk) {
        var g = Hotel.getGuest(bk.guestId) || {};
        cls = bk.status === 'checked_in' ? 'inhouse' : 'booked';
        title = esc((g.name || '') + ' · ' + bk.checkIn + ' → ' + bk.checkOut);
        inner = '<span class="init">' + esc((g.name || '?').trim().charAt(0).toUpperCase()) + '</span>';
      }
      var click = (cls === 'free')
        ? ' onclick="openBookingModal({roomId:\'' + r.id + '\',checkIn:\'' + ds2 + '\'})"'
        : (bk ? ' onclick="openBookingDetail(\'' + bk.id + '\')"' : '');
      cells += '<td class="cell ' + cls + (ds2 === today ? ' today' : '') + '" title="' + title + '"' + click + '>' + inner + '</td>';
    }
    return '<tr><td class="rc"><b>' + esc(r.number) + '</b><i>' + esc((Hotel.getType(r.typeId) || {}).name || '') + '</i></td>' + cells + '</tr>';
  }).join('');
  function shift(n) {
    var d = new Date(y, m - 1 + n, 1);
    calCursor = d.getFullYear() + '-' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    render();
  }
  window._calShift = shift;
  root.innerHTML =
    '<div class="pagehead"><h2>Bookings — ' + monthLabel + '</h2>' +
    '<div class="head-actions"><button class="btn" onclick="_calShift(-1)">‹ Prev</button>' +
    '<button class="btn" onclick="_calShift(1)">Next ›</button>' +
    '<button class="btn primary" onclick="openBookingModal()">+ New booking</button></div></div>' +
    '<div class="legend"><span class="chip st-occupied">Reserved</span> <span class="chip st-dirty">In-house</span> ' +
    '<span class="chip st-blocked">Blocked</span> <span class="chip st-ooo">Out of order</span> ' +
    '<span class="muted">Click a free night to book · click a booked night for details</span></div>' +
    (s.rooms.length ? '<div class="calscroll"><table class="cal">' + head + rows + '</table></div>'
      : '<div class="empty">No rooms yet.</div>');
}

/* ---------- FRONT DESK ---------- */
function vFrontdesk(root) {
  var s = Hotel.state(), today = Hotel.todayStr();
  function row(b, btn) {
    var g = Hotel.getGuest(b.guestId) || {}, r = Hotel.getRoom(b.roomId) || {};
    var st = Hotel.guestStats(g.id);
    return '<div class="listrow"><div><b>' + esc(g.name || '?') + '</b>' +
      (st.stays ? ' <span class="chip st-occupied">↻ repeat</span>' : '') +
      '<div class="muted">Room ' + esc(r.number || '?') + ' · ' + Hotel.fmtDateShort(b.checkIn) + ' → ' + Hotel.fmtDateShort(b.checkOut) +
      ' · ' + Hotel.fmtMoney(Hotel.bookingRoomTotal(b)) + '</div></div><div>' + btn + '</div></div>';
  }
  var arrivals = s.bookings.filter(function (b) { return b.status === 'reserved' && b.checkIn <= today; });
  var inhouse = s.bookings.filter(function (b) { return b.status === 'checked_in'; });
  var departures = inhouse.filter(function (b) { return b.checkOut <= today; });
  root.innerHTML =
    '<div class="pagehead"><h2>Front Desk — ' + Hotel.fmtDate(today) + '</h2>' +
    '<div class="head-actions"><button class="btn primary" onclick="openBookingModal()">+ Walk-in / booking</button></div></div>' +
    '<div class="deskcols">' +
    '<div class="deskcol"><h3>⬇ Arrivals (' + arrivals.length + ')</h3>' +
      (arrivals.length ? arrivals.map(function (b) { return row(b, '<button class="btn sm primary" onclick="doCheckIn(\'' + b.id + '\')">Check in</button>'); }).join('') : '<div class="empty">None due.</div>') + '</div>' +
    '<div class="deskcol"><h3>🏨 In-house (' + inhouse.length + ')</h3>' +
      (inhouse.length ? inhouse.map(function (b) { return row(b, '<button class="btn sm" onclick="openBookingDetail(\'' + b.id + '\')">View</button>'); }).join('') : '<div class="empty">No guests in-house.</div>') + '</div>' +
    '<div class="deskcol"><h3>⬆ Departures (' + departures.length + ')</h3>' +
      (departures.length ? departures.map(function (b) { return row(b, '<button class="btn sm primary" onclick="openCheckoutModal(\'' + b.id + '\')">Check out</button>'); }).join('') : '<div class="empty">None due.</div>') + '</div>' +
    '</div>';
}

/* ---------- CHECKOUT + INVOICE ---------- */
function openCheckoutModal(bookingId) {
  var b = Hotel.getBooking(bookingId); if (!b) return;
  var g = Hotel.getGuest(b.guestId) || {}, r = Hotel.getRoom(b.roomId) || {};
  var defGst = Hotel.defaultGstPct(b);
  var lines = b.rates.map(function (x) {
    return '<div class="fline"><span>Room ' + esc(r.number || '?') + ' · ' + Hotel.fmtDateShort(x.date) + ' <i>(' + x.kind + ')</i></span><b>' + Hotel.fmtMoney(x.rate) + '</b></div>';
  }).join('');
  openModal(
    '<h3>Check-out &amp; invoice — ' + esc(g.name || '?') + '</h3>' +
    '<div class="folio">' + lines + '</div>' +
    '<div id="co-extras">' + (b.extras || []).map(function (x, i) {
      return '<div class="fline"><span>' + esc(x.label) + '</span><b>' + Hotel.fmtMoney(x.amount) + '</b></div>';
    }).join('') + '</div>' +
    '<div class="frow"><label>Extra label<input id="co-xlabel" placeholder="Food, laundry…"></label>' +
    '<label>Amount (₹)<input id="co-xamt" type="number" min="0" value="0"></label>' +
    '<label>&nbsp;<button class="btn sm" onclick="coAddExtra()">+ Add</button></label></div>' +
    '<div class="frow"><label>Discount (₹)<input id="co-disc" type="number" min="0" value="' + (b.discount || 0) + '" oninput="coRecalc()"></label>' +
    '<label>GST %<input id="co-gst" type="number" min="0" max="28" value="' + defGst + '" oninput="coRecalc()"></label></div>' +
    '<div id="co-total" class="cototal"></div>' +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Cancel</button>' +
    '<button class="btn primary" onclick="doCheckout(\'' + b.id + '\')">Confirm check-out &amp; generate invoice</button></div>'
  );
  window._coExtras = (b.extras || []).map(function (x) { return { label: x.label, amount: +x.amount || 0 }; });
  window._coBooking = b.id;
  coRecalc();
}
function coAddExtra() {
  var l = el('co-xlabel').value.trim(), a = +el('co-xamt').value || 0;
  if (!l || a <= 0) { toast('Enter an extra label and amount.', true); return; }
  window._coExtras.push({ label: l, amount: a });
  el('co-xlabel').value = ''; el('co-xamt').value = 0;
  el('co-extras').innerHTML = window._coExtras.map(function (x) {
    return '<div class="fline"><span>' + esc(x.label) + '</span><b>' + Hotel.fmtMoney(x.amount) + '</b></div>';
  }).join('');
  coRecalc();
}
function coRecalc() {
  var b = Hotel.getBooking(window._coBooking); if (!b) return;
  var roomTotal = Hotel.bookingRoomTotal(b);
  var ex = window._coExtras.reduce(function (a, x) { return a + x.amount; }, 0);
  var disc = +el('co-disc').value || 0;
  var sub = Math.max(0, roomTotal + ex - disc);
  var gstPct = +el('co-gst').value || 0;
  var gst = sub * gstPct / 100, tot = sub + gst;
  el('co-total').innerHTML =
    '<div class="fline"><span>Subtotal</span><b>' + Hotel.fmtMoney(roomTotal + ex) + '</b></div>' +
    (disc ? '<div class="fline"><span>Discount</span><b>− ' + Hotel.fmtMoney(disc) + '</b></div>' : '') +
    '<div class="fline"><span>GST (' + gstPct + '%)</span><b>' + Hotel.fmtMoney(gst, 2) + '</b></div>' +
    '<div class="fline total"><span>Grand total</span><b>' + Hotel.fmtMoney(tot, 2) + '</b></div>';
}
function doCheckout(bookingId) {
  var r = Hotel.checkOut(bookingId, {
    extras: window._coExtras,
    discount: +el('co-disc').value || 0,
    gstPct: +el('co-gst').value || 0
  });
  if (!r.ok) { toast(r.error, true); return; }
  toast('Checked out — invoice ' + r.invoice.no + ' · ' + Hotel.fmtMoney(r.invoice.total, 2));
  openInvoice(r.invoice.id);
  render();
}
function openInvoice(invId) {
  var inv = Hotel.state().invoices.find(function (i) { return i.id === invId; }); if (!inv) return;
  var b = Hotel.getBooking(inv.bookingId) || {}, g = Hotel.getGuest(inv.guestId) || {}, r = Hotel.getRoom(inv.roomId) || {};
  var s = Hotel.state().settings;
  var lines = inv.lines.map(function (x) {
    return '<tr><td>' + esc(x.label) + '</td><td class="r">' + Hotel.fmtMoney(x.amount, 2) + '</td></tr>';
  }).join('');
  openModal(
    '<div class="invoice" id="print-area">' +
    '<div class="inv-head"><div><h2>' + esc(s.propertyName) + '</h2><div class="muted">Tax Invoice</div></div>' +
    '<div class="r"><b>' + esc(inv.no) + '</b><div class="muted">' + Hotel.fmtDate(inv.issuedAt) + '</div></div></div>' +
    '<div class="kv"><span>Billed to</span><b>' + esc(g.name || '') + (g.phone ? ' · ' + esc(g.phone) : '') + '</b></div>' +
    '<div class="kv"><span>Stay</span><b>Room ' + esc(r.number || '?') + ' · ' + Hotel.fmtDate(b.checkIn) + ' → ' + Hotel.fmtDate(b.checkOut) + '</b></div>' +
    '<table class="invtable"><tr><th>Description</th><th class="r">Amount</th></tr>' + lines +
    '<tr><td>Subtotal</td><td class="r">' + Hotel.fmtMoney(inv.subtotal, 2) + '</td></tr>' +
    '<tr><td>GST @ ' + inv.gstPct + '%</td><td class="r">' + Hotel.fmtMoney(inv.gst, 2) + '</td></tr>' +
    '<tr class="gt"><td>Grand total</td><td class="r">' + Hotel.fmtMoney(inv.total, 2) + '</td></tr></table>' +
    '<div class="muted center">Thank you for staying with us.</div></div>' +
    '<div class="macts noprint"><button class="btn ghost" onclick="closeModal()">Close</button>' +
    '<button class="btn primary" onclick="window.print()">🖨 Print invoice</button></div>'
  );
}

/* ---------- REPORTS ---------- */
function vReports(root) {
  var rep = Hotel.occupancyReport(repStart, repEnd);
  var typeRows = rep.byType.map(function (t) {
    return '<tr><td>' + esc(t.name) + '</td><td class="r">' + t.sold + '</td><td class="r">' + Hotel.fmtMoney(t.rev) + '</td><td class="r">' + Hotel.fmtMoney(t.adr) + '</td></tr>';
  }).join('');
  function preset(label, s, e) { return '<button class="btn sm" onclick="setRep(\'' + s + '\',\'' + e + '\')">' + label + '</button>'; }
  var t = Hotel.todayStr();
  var mStart = t.slice(0, 7) + '-01';
  var lm = (function () { var d = new Date(+t.slice(0,4), +t.slice(5,7) - 2, 1); return d.getFullYear() + '-' + (d.getMonth()+1<10?'0':'') + (d.getMonth()+1) + '-01'; })();
  var lmEnd = mStart;
  root.innerHTML =
    '<div class="pagehead"><h2>Occupancy Report</h2>' +
    '<div class="head-actions"><button class="btn" onclick="window.print()">🖨 Print</button></div></div>' +
    '<div class="repbar">' +
    preset('Today', t, Hotel.addDaysSafe(t, 1)) +
    preset('Yesterday', Hotel.addDaysSafe(t, -1), t) +
    preset('Last 7 days', Hotel.addDaysSafe(t, -6), Hotel.addDaysSafe(t, 1)) +
    preset('This month', mStart, Hotel.addDaysSafe(t, 1)) +
    preset('Last month', lm, lmEnd) +
    '<label class="inline">From <input type="date" id="rep-s" value="' + repStart + '"></label>' +
    '<label class="inline">To <input type="date" id="rep-e" value="' + repEnd + '"></label>' +
    '<button class="btn sm primary" onclick="setRep(el(\'rep-s\').value, el(\'rep-e\').value)">Apply</button></div>' +
    '<div class="muted">Period: ' + Hotel.fmtDate(rep.start) + ' → ' + Hotel.fmtDate(rep.end) + ' (' + rep.days + ' night(s), ' + rep.rooms + ' sellable rooms)</div>' +
    '<div class="kpis">' +
    '<div class="kpi"><div class="kpi-v">' + rep.occupancyPct + '%</div><div class="kpi-l">Occupancy</div></div>' +
    '<div class="kpi"><div class="kpi-v">' + rep.soldNights + '</div><div class="kpi-l">Room-nights sold</div></div>' +
    '<div class="kpi"><div class="kpi-v">' + Hotel.fmtMoney(rep.revenue) + '</div><div class="kpi-l">Revenue</div></div>' +
    '<div class="kpi"><div class="kpi-v">' + Hotel.fmtMoney(rep.adr) + '</div><div class="kpi-l">ADR</div></div>' +
    '<div class="kpi"><div class="kpi-v">' + Hotel.fmtMoney(rep.revpar) + '</div><div class="kpi-l">RevPAR</div></div>' +
    '</div>' +
    '<h3>By room type</h3>' +
    '<table class="dtable"><tr><th>Room type</th><th class="r">Nights sold</th><th class="r">Revenue</th><th class="r">ADR</th></tr>' + typeRows + '</table>' +
    '<div class="muted">Formulas: Occupancy = sold ÷ (rooms × nights) · ADR = revenue ÷ sold nights · RevPAR = revenue ÷ (rooms × nights). ' +
    'Extras &amp; discounts count when the stay checks out inside the period.</div>';
  window.setRep = function (s, e) {
    if (!s || !e || !(e > s)) { toast('Pick a valid date range.', true); return; }
    repStart = s; repEnd = e; render();
  };
}

/* ---------- ROOMS & TARIFFS ---------- */
function vRooms(root) {
  var s = Hotel.state();
  var typeCards = s.roomTypes.map(function (t) {
    var n = s.rooms.filter(function (r) { return r.typeId === t.id; }).length;
    var seasons = (t.seasons || []).map(function (x) {
      return '<div class="sline">' + esc(x.name) + ': ' + x.start + ' → ' + x.end + ' @ <b>' + Hotel.fmtMoney(x.rate) + '</b></div>';
    }).join('') || '<div class="muted">No seasonal rates.</div>';
    return '<div class="tcard"><div class="tc-head"><h3>' + esc(t.name) + '</h3>' +
      '<button class="btn sm" onclick="openTypeModal(\'' + t.id + '\')">Edit</button></div>' +
      '<div class="kv"><span>Rooms</span><b>' + n + '</b></div>' +
      '<div class="kv"><span>Weekday</span><b>' + Hotel.fmtMoney(t.baseRate) + '</b></div>' +
      '<div class="kv"><span>Weekend</span><b>' + Hotel.fmtMoney(t.weekendRate) + '</b></div>' +
      '<div class="kv"><span>Extra bed</span><b>' + Hotel.fmtMoney(t.extraBedCharge) + '</b></div>' +
      '<h4>Seasonal rates</h4>' + seasons + '</div>';
  }).join('');
  var roomRows = s.rooms.map(function (r) {
    var t = Hotel.getType(r.typeId);
    var opts = Object.keys(STATUS).map(function (k) {
      return '<option value="' + k + '"' + (r.status === k ? ' selected' : '') + '>' + STATUS[k].label + '</option>';
    }).join('');
    return '<tr><td><b>' + esc(r.number) + '</b></td><td>' + esc(t ? t.name : '') + '</td>' +
      '<td><select onchange="roomSet(\'' + r.id + '\',this.value)">' + opts + '</select></td></tr>';
  }).join('');
  root.innerHTML =
    '<div class="pagehead"><h2>Rooms &amp; Tariffs</h2>' +
    '<div class="head-actions"><button class="btn" onclick="openTypeModal()">+ Room type</button>' +
    '<button class="btn primary" onclick="openRoomModal()">+ Add room</button></div></div>' +
    '<h3>Room types &amp; tariff plans</h3>' +
    (s.roomTypes.length ? '<div class="tcards">' + typeCards + '</div>' : '<div class="empty">No room types yet.</div>') +
    '<h3>Rooms (' + s.rooms.length + ')</h3>' +
    (s.rooms.length ? '<table class="dtable"><tr><th>Room</th><th>Type</th><th>Status</th></tr>' + roomRows + '</table>' : '<div class="empty">No rooms yet.</div>') +
    '<h3>⚙ Settings</h3><div class="settings">' +
    '<label>Property name<input id="set-prop" value="' + esc(s.settings.propertyName) + '"></label>' +
    '<label>Default GST %<input id="set-gst" type="number" min="0" max="28" value="' + s.settings.gstPct + '"></label>' +
    '<button class="btn primary" onclick="saveSettings()">Save settings</button></div>' +
    '<div class="muted">Weekend nights: Friday &amp; Saturday. Seasonal rates override weekend/weekday. Data is stored on this device only (offline).</div>';
}
function saveSettings() {
  var s = Hotel.state().settings;
  s.propertyName = el('set-prop').value.trim() || 'My Hotel';
  s.gstPct = +el('set-gst').value || 0;
  Hotel.save(); toast('Settings saved'); render();
}
function openTypeModal(typeId) {
  var t = typeId ? Hotel.getType(typeId) : { name: '', baseRate: 2500, weekendRate: 3000, extraBedCharge: 500, seasons: [] };
  if (!t) return;
  var seasons = (t.seasons || []).map(function (x, i) {
    return '<div class="srow" data-i="' + i + '"><input class="sn" value="' + esc(x.name) + '" placeholder="Season name">' +
      '<input class="ss" type="text" value="' + esc(x.start) + '" placeholder="MM-DD" maxlength="5">' +
      '<input class="se" type="text" value="' + esc(x.end) + '" placeholder="MM-DD" maxlength="5">' +
      '<input class="sr" type="number" value="' + x.rate + '" placeholder="₹/night">' +
      '<button class="btn sm ghost" onclick="this.parentNode.remove()">✕</button></div>';
  }).join('');
  openModal(
    '<h3>' + (typeId ? 'Edit room type' : 'New room type') + '</h3><div class="form">' +
    '<label>Name*<input id="tp-name" value="' + esc(t.name) + '" placeholder="Standard / Deluxe / Suite"></label>' +
    '<div class="frow"><label>Weekday rate (₹)<input id="tp-base" type="number" min="0" value="' + t.baseRate + '"></label>' +
    '<label>Weekend rate (₹)<input id="tp-wknd" type="number" min="0" value="' + t.weekendRate + '"></label>' +
    '<label>Extra bed (₹)<input id="tp-eb" type="number" min="0" value="' + t.extraBedCharge + '"></label></div>' +
    '<h4>Seasonal rates <span class="muted">(MM-DD ranges, override other rates)</span></h4>' +
    '<div id="tp-seasons">' + seasons + '</div>' +
    '<button class="btn sm" onclick="tpAddSeason()">+ Add season</button></div>' +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Cancel</button>' +
    '<button class="btn primary" onclick="submitType(\'' + (typeId || '') + '\')">Save</button></div>'
  );
  window.tpAddSeason = function () {
    var d = document.createElement('div'); d.className = 'srow';
    d.innerHTML = '<input class="sn" placeholder="Season name"><input class="ss" type="text" placeholder="MM-DD" maxlength="5">' +
      '<input class="se" type="text" placeholder="MM-DD" maxlength="5"><input class="sr" type="number" placeholder="₹/night">' +
      '<button class="btn sm ghost" onclick="this.parentNode.remove()">✕</button>';
    el('tp-seasons').appendChild(d);
  };
}
function submitType(typeId) {
  var seasons = [];
  Array.prototype.forEach.call(document.querySelectorAll('#tp-seasons .srow'), function (row) {
    var nm = row.querySelector('.sn').value.trim(), st = row.querySelector('.ss').value.trim(),
        en = row.querySelector('.se').value.trim(), rt = +row.querySelector('.sr').value || 0;
    if (nm && st && en && rt > 0) seasons.push({ name: nm, start: st, end: en, rate: rt });
  });
  var o = { name: el('tp-name').value, baseRate: el('tp-base').value, weekendRate: el('tp-wknd').value, extraBedCharge: el('tp-eb').value, seasons: seasons };
  var r = typeId ? Hotel.updateRoomType(typeId, o) : Hotel.addRoomType(o);
  if (!r.ok) { toast(r.error, true); return; }
  closeModal(); toast('Room type saved'); render();
}
function openRoomModal() {
  var s = Hotel.state();
  if (!s.roomTypes.length) { toast('Create a room type first.', true); return; }
  var opts = s.roomTypes.map(function (t) { return '<option value="' + t.id + '">' + esc(t.name) + '</option>'; }).join('');
  openModal('<h3>Add room</h3><div class="form">' +
    '<label>Room number*<input id="rm-num" placeholder="101"></label>' +
    '<label>Room type<select id="rm-type">' + opts + '</select></label></div>' +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Cancel</button>' +
    '<button class="btn primary" onclick="submitRoom()">Add room</button></div>');
}
function submitRoom() {
  var r = Hotel.addRoom(el('rm-num').value, el('rm-type').value);
  if (!r.ok) { toast(r.error, true); return; }
  closeModal(); toast('Room ' + r.room.number + ' added'); render();
}

/* ---------- GUESTS ---------- */
function vGuests(root) {
  var s = Hotel.state();
  var q = (el('gq') ? el('gq').value : '') || '';
  var list = q ? Hotel.findGuest(q) : s.guests.slice();
  var rows = list.map(function (g) {
    var st = Hotel.guestStats(g.id);
    return '<div class="listrow" onclick="openGuest(\'' + g.id + '\')"><div><b>' + esc(g.name) + '</b>' +
      (st.stays >= 1 && Hotel.guestBookings(g.id).length > 0 ? '' : '') +
      (st.stays > 0 ? ' <span class="chip st-occupied">↻ repeat · ' + st.stays + ' stay(s)</span>' : '<span class="chip st-available">new</span>') +
      '<div class="muted">' + esc(g.phone || 'no phone') + ' · spent ' + Hotel.fmtMoney(st.spent) + '</div></div>' +
      '<div class="muted">›</div></div>';
  }).join('');
  root.innerHTML =
    '<div class="pagehead"><h2>Guests (' + s.guests.length + ')</h2></div>' +
    '<input id="gq" class="search" placeholder="Search name, phone, email…" value="' + esc(q) + '" oninput="vGuestsRefresh()">' +
    (list.length ? rows : '<div class="empty">No guests found.</div>');
  window.vGuestsRefresh = function () { vGuests(el('view')); var nq = el('gq'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); };
}
function openGuest(gid) {
  var g = Hotel.getGuest(gid); if (!g) return;
  var st = Hotel.guestStats(g.id);
  var stays = Hotel.guestBookings(g.id).map(function (b) {
    var r = Hotel.getRoom(b.roomId) || {};
    return '<div class="fline"><span>' + Hotel.fmtDate(b.checkIn) + ' → ' + Hotel.fmtDate(b.checkOut) + ' · Room ' + esc(r.number || '?') + ' <i>(' + (BK_STATUS[b.status] || b.status) + ')</i></span><b>' + Hotel.fmtMoney(Hotel.bookingRoomTotal(b)) + '</b></div>';
  }).join('') || '<div class="muted">No stays yet.</div>';
  openModal(
    '<h3>' + esc(g.name) + (st.stays > 0 ? ' <span class="chip st-occupied">↻ repeat guest</span>' : '') + '</h3>' +
    '<div class="kv"><span>Phone</span><b>' + esc(g.phone || '—') + '</b></div>' +
    '<div class="kv"><span>Email</span><b>' + esc(g.email || '—') + '</b></div>' +
    '<div class="kv"><span>ID</span><b>' + esc((g.idType || '') + (g.idNumber ? ' · ' + g.idNumber : '') || '—') + '</b></div>' +
    '<div class="kv"><span>Stays</span><b>' + st.stays + ' · lifetime ' + Hotel.fmtMoney(st.spent) + '</b></div>' +
    (g.notes ? '<div class="kv"><span>Notes</span><b>' + esc(g.notes) + '</b></div>' : '') +
    '<h4>Stay history</h4><div class="folio">' + stays + '</div>' +
    '<div class="macts"><button class="btn ghost" onclick="closeModal()">Close</button></div>'
  );
}

/* ---------- seed demo data (first run only) ---------- */
function seedIfEmpty() {
  var s = Hotel.state();
  if (s.rooms.length) return;
  var std = Hotel.addRoomType({ name: 'Standard', baseRate: 2500, weekendRate: 3000, extraBedCharge: 500, seasons: [] }).type;
  var dlx = Hotel.addRoomType({
    name: 'Deluxe', baseRate: 4000, weekendRate: 4800, extraBedCharge: 800,
    seasons: [{ name: 'Diwali Peak', start: '10-20', end: '11-05', rate: 5500 }]
  }).type;
  var ste = Hotel.addRoomType({ name: 'Suite', baseRate: 7000, weekendRate: 8500, extraBedCharge: 1000, seasons: [] }).type;
  ['101', '102', '103', '104', '105', '106'].forEach(function (n) { Hotel.addRoom(n, std.id); });
  ['201', '202', '203', '204'].forEach(function (n) { Hotel.addRoom(n, dlx.id); });
  ['301', '302'].forEach(function (n) { Hotel.addRoom(n, ste.id); });
  // repeat guest with one completed past stay
  var g = Hotel.findOrCreateGuest({ name: 'Aarav Mehta', phone: '+91 98200 12345', email: 'aarav.mehta@example.com', idType: 'Aadhaar', idNumber: 'XXXX-XXXX-1234' }).guest;
  var r101 = Hotel.state().rooms.find(function (x) { return x.number === '101'; });
  var past = Hotel.createBooking({
    roomId: r101.id, guestId: g.id,
    checkIn: Hotel.addDaysSafe(Hotel.todayStr(), -10), checkOut: Hotel.addDaysSafe(Hotel.todayStr(), -8),
    partySize: 2
  });
  if (past.ok) { Hotel.checkIn(past.booking.id); Hotel.checkOut(past.booking.id, { extras: [{ label: 'Restaurant', amount: 850 }], discount: 0, gstPct: 12 }); }
  // one arrival due today
  var r201 = Hotel.state().rooms.find(function (x) { return x.number === '201'; });
  Hotel.createBooking({
    roomId: r201.id,
    guest: { name: 'Sara Thomas', phone: '+91 98111 22233', idType: 'Passport', idNumber: 'N1234567' },
    checkIn: Hotel.todayStr(), checkOut: Hotel.addDaysSafe(Hotel.todayStr(), 2), partySize: 2
  });
}
Hotel.addDaysSafe = function (s, n) {
  var d = parseD(s); d.setDate(d.getDate() + n); return toStr(d);
};

/* ---------- boot ---------- */
Hotel.load();
seedIfEmpty();
document.addEventListener('DOMContentLoaded', function () {
  render();
  // default report = last 7 days so KPIs are non-empty on first open
  var t = Hotel.todayStr();
  repStart = Hotel.addDaysSafe(t, -6); repEnd = Hotel.addDaysSafe(t, 1);
  if (view === 'reports') render();
});
/* test hook: expose UI entry points (harmless in production) */
Hotel._ui = {
  go: go, render: render, openModal: openModal, closeModal: closeModal,
  openBookingModal: openBookingModal, submitBooking: submitBooking,
  openBookingDetail: openBookingDetail, doCheckIn: doCheckIn, doCancel: doCancel,
  openCheckoutModal: openCheckoutModal, doCheckout: doCheckout, openInvoice: openInvoice,
  roomSet: roomSet, roomCheckinPick: roomCheckinPick, openGuest: openGuest,
  openTypeModal: openTypeModal, submitType: submitType, openRoomModal: openRoomModal,
  submitRoom: submitRoom, saveSettings: saveSettings, pickGuest: pickGuest
};

})();
