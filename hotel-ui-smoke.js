/* UI smoke test for VQ Hotel Manager: stub DOM, load real app.js, drive the real UI functions.
   Run: node hotel-ui-smoke.js */
function makeEl() {
  return { innerHTML: '', textContent: '', className: '', value: '',
    appendChild: function () {}, remove: function () {}, focus: function () {},
    setSelectionRange: function () {}, querySelector: function () { return makeEl(); } };
}
var els = {};
function E(id) { return document.getElementById(id); }
global.document = {
  getElementById: function (id) { return els[id] || (els[id] = makeEl()); },
  createElement: function () { return makeEl(); },
  querySelectorAll: function () { return []; },
  addEventListener: function (ev, fn) { if (ev === 'DOMContentLoaded') fn(); }
};
global.window = global;
global.print = function () {};

var Hotel = require('./app.js');
var UI = Hotel._ui;
var passed = 0, failed = 0;
function ok(cond, name, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

ok(Hotel.state().rooms.length === 12, 'seeded 12 rooms', Hotel.state().rooms.length);
ok(/Room Status Board/.test(els['view'].innerHTML), 'dashboard renders');

UI.go('calendar'); ok(/Bookings/.test(els['view'].innerHTML), 'calendar renders');
UI.go('frontdesk'); ok(/Front Desk/.test(els['view'].innerHTML), 'frontdesk renders');
UI.go('reports'); ok(/Occupancy Report/.test(els['view'].innerHTML), 'reports renders');
UI.go('rooms'); ok(/Rooms &amp; Tariffs/.test(els['view'].innerHTML), 'rooms view renders');
UI.go('guests'); ok(/Aarav Mehta/.test(els['view'].innerHTML), 'guests view shows seeded repeat guest');

// full UI flow: new booking modal -> submit -> check-in -> checkout modal -> invoice
UI.go('dashboard');
var n0 = Hotel.state().bookings.length;
UI.openBookingModal();
ok(/New booking/.test(els['modal-root'].innerHTML), 'booking modal opens');
var room = Hotel.state().rooms.find(function (r) { return r.number === '102'; });
E('bk-name').value = 'Smoke Guest'; E('bk-phone').value = '+91 91111 11111';
E('bk-email').value = ''; E('bk-idtype').value = 'Aadhaar'; E('bk-idnum').value = 'X1';
E('bk-room').value = room.id; E('bk-ci').value = '2026-11-20'; E('bk-co').value = '2026-11-22';
E('bk-party').value = '2'; E('bk-notes').value = '';
UI.submitBooking();
ok(Hotel.state().bookings.length === n0 + 1, 'UI booking created', Hotel.state().bookings.length);
var bk = Hotel.state().bookings[Hotel.state().bookings.length - 1];
ok(bk.status === 'reserved' && bk.rates.length === 2, 'booking has 2 night rates');

UI.doCheckIn(bk.id);
ok(Hotel.getBooking(bk.id).status === 'checked_in', 'UI check-in works');
ok(Hotel.getRoom(room.id).status === 'occupied', 'room occupied after UI check-in');

UI.openCheckoutModal(bk.id);
ok(/Check-out/.test(els['modal-root'].innerHTML), 'checkout modal opens');
E('co-disc').value = '100'; E('co-gst').value = '12';
UI.doCheckout(bk.id);
var inv = Hotel.state().invoices[Hotel.state().invoices.length - 1];
ok(inv && inv.bookingId === bk.id, 'UI checkout generated invoice ' + (inv && inv.no));
ok(Hotel.getRoom(room.id).status === 'dirty', 'room dirty after UI checkout');
ok(/Tax Invoice/.test(els['modal-root'].innerHTML), 'invoice view renders');

// housekeeping toggle via UI
UI.roomSet(room.id, 'available');
ok(Hotel.getRoom(room.id).status === 'available', 'UI housekeeping toggle dirty->available');

// guest history modal
var g = Hotel.findGuest('aarav')[0];
UI.openGuest(g.id);
ok(/Stay history/.test(els['modal-root'].innerHTML) && /repeat guest/.test(els['modal-root'].innerHTML), 'guest history shows repeat flag');

// overbooking guard through UI path (createBooking) — active reservation blocks overlap
var r103 = Hotel.state().rooms.find(function (r) { return r.number === '103'; });
var hold = Hotel.createBooking({ roomId: r103.id, guest: { name: 'Holder', phone: '8' },
  checkIn: '2026-12-01', checkOut: '2026-12-03' });
var dup = Hotel.createBooking({ roomId: r103.id, guest: { name: 'Dup', phone: '9' },
  checkIn: '2026-12-02', checkOut: '2026-12-04' });
ok(hold.ok && !dup.ok && /verbooking/i.test(dup.error), 'UI-path overbooking still blocked', dup.error);

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
