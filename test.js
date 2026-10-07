/* Logic tests for VQ Hotel Manager — run with: node test.js */
var Hotel = require('./app.js');

var passed = 0, failed = 0;
function ok(cond, name, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function approx(a, b, tol) { return Math.abs(a - b) <= (tol == null ? 0.01 : tol); }

console.log('== rooms + tariffs ==');
Hotel.reset();
var t = Hotel.addRoomType({ name: 'Standard', baseRate: 2500, weekendRate: 3000, extraBedCharge: 500,
  seasons: [{ name: 'Diwali', start: '10-20', end: '11-05', rate: 4000 }] });
ok(t.ok, 'addRoomType');
var r1 = Hotel.addRoom('101', t.type.id); var r2 = Hotel.addRoom('102', t.type.id);
ok(r1.ok && r2.ok, 'addRoom x2');
ok(!Hotel.addRoom('101', t.type.id).ok, 'duplicate room number rejected');

var tf1 = Hotel.tariffFor(t.type.id, '2026-09-15'); // Tuesday
var tf2 = Hotel.tariffFor(t.type.id, '2026-09-18'); // Friday
var tf3 = Hotel.tariffFor(t.type.id, '2026-10-25'); // Sunday, in Diwali season
ok(tf1.rate === 2500 && tf1.kind === 'weekday', 'weekday tariff', JSON.stringify(tf1));
ok(tf2.rate === 3000 && tf2.kind === 'weekend', 'weekend tariff', JSON.stringify(tf2));
ok(tf3.rate === 4000 && tf3.kind === 'season', 'season tariff overrides', JSON.stringify(tf3));

console.log('== bookings + overbooking guard ==');
var b1 = Hotel.createBooking({ roomId: r1.room.id, guest: { name: 'Test Guest', phone: '+91 90000 00001' },
  checkIn: '2026-10-20', checkOut: '2026-10-23', partySize: 2 });
ok(b1.ok, 'create booking', b1.error);
ok(Hotel.bookingRoomTotal(b1.booking) === 12000, 'season rate auto-applied 3x4000', Hotel.bookingRoomTotal(b1.booking));

var bDup = Hotel.createBooking({ roomId: r1.room.id, guest: { name: 'Sneaky', phone: '+91 90000 00002' },
  checkIn: '2026-10-22', checkOut: '2026-10-24' });
ok(!bDup.ok && /verbooking/i.test(bDup.error), 'overbooking guard blocks double-book', bDup.error);

var bEdge = Hotel.createBooking({ roomId: r1.room.id, guest: { name: 'Edge Case', phone: '+91 90000 00003' },
  checkIn: '2026-10-23', checkOut: '2026-10-25' }); // touches checkout day = OK
ok(bEdge.ok, 'back-to-back booking allowed', bEdge.error);

var bOther = Hotel.createBooking({ roomId: r2.room.id, guest: { name: 'Other Room', phone: '+91 90000 00004' },
  checkIn: '2026-10-20', checkOut: '2026-10-23' });
ok(bOther.ok, 'same dates different room OK', bOther.error);

var blk = Hotel.setRoomStatus(r2.room.id, 'blocked');
var bBlk = Hotel.createBooking({ roomId: r2.room.id, guest: { name: 'Blocked Try', phone: '+91 90000 00005' },
  checkIn: '2026-12-01', checkOut: '2026-12-03' });
ok(blk.ok && !bBlk.ok, 'blocked room refuses booking');
Hotel.setRoomStatus(r2.room.id, 'available');

console.log('== check-in / check-out / invoice ==');
var ci = Hotel.checkIn(b1.booking.id);
ok(ci.ok && ci.booking.status === 'checked_in' && ci.room.status === 'occupied', 'check-in flips room to occupied');

var co = Hotel.checkOut(b1.booking.id, { extras: [{ label: 'Food', amount: 500 }], discount: 0, gstPct: 12 });
ok(co.ok, 'check-out', co.error);
var inv = co.invoice;
ok(inv.subtotal === 12500, 'invoice subtotal 12000+500', inv.subtotal);
ok(inv.gst === 1500 && inv.gstPct === 12, 'GST 12%', inv.gst);
ok(inv.total === 14000, 'invoice total 14000', inv.total);
ok(inv.lines.length === 4, 'invoice lines = 3 nights + 1 extra', inv.lines.length);
ok(co.room.status === 'dirty', 'check-out marks room dirty');

console.log('== housekeeping toggle ==');
var hk = Hotel.setRoomStatus(r1.room.id, 'available');
ok(hk.ok && Hotel.getRoom(r1.room.id).status === 'available', 'dirty -> available one-tap');

console.log('== repeat guest ==');
var bRep = Hotel.createBooking({ roomId: r1.room.id, guest: { name: 'Test Guest', phone: '+91 90000 00001' },
  checkIn: '2026-12-10', checkOut: '2026-12-12' });
ok(bRep.ok && bRep.repeatGuest === true, 'repeat guest flagged', JSON.stringify(bRep.repeatGuest));
var hits = Hotel.findGuest('test guest');
ok(hits.length === 1, 'guest search finds repeat guest');
var gs = Hotel.guestStats(hits[0].id);
ok(gs.stays === 1 && gs.spent === 14000, 'guest stats: 1 stay, spent 14000', JSON.stringify(gs));

console.log('== occupancy report math ==');
Hotel.reset();
var st = Hotel.addRoomType({ name: 'Standard', baseRate: 2500, weekendRate: 3000, extraBedCharge: 500, seasons: [] }).type;
var ra = Hotel.addRoom('101', st.id).room, rb = Hotel.addRoom('102', st.id).room;
// period 2026-11-10 -> 2026-11-13 : 3 nights (Tue, Wed, Thu), 2 rooms
var ba = Hotel.createBooking({ roomId: ra.id, guest: { name: 'A', phone: '1' }, checkIn: '2026-11-10', checkOut: '2026-11-13' });
var bb = Hotel.createBooking({ roomId: rb.id, guest: { name: 'B', phone: '2' }, checkIn: '2026-11-11', checkOut: '2026-11-12' });
Hotel.checkIn(ba.booking.id); Hotel.checkOut(ba.booking.id, { gstPct: 12 });
Hotel.checkIn(bb.booking.id); Hotel.checkOut(bb.booking.id, { gstPct: 12 });
var rep = Hotel.occupancyReport('2026-11-10', '2026-11-13');
// hand calc: sold=4, avail=6, occ=66.67%, revenue=10000, ADR=2500, RevPAR=1666.67
ok(rep.soldNights === 4, 'sold nights = 4', rep.soldNights);
ok(rep.availableNights === 6, 'available nights = 6', rep.availableNights);
ok(approx(rep.occupancyPct, 66.67, 0.01), 'occupancy 66.67%', rep.occupancyPct);
ok(rep.revenue === 10000, 'revenue 10000', rep.revenue);
ok(rep.adr === 2500, 'ADR 2500', rep.adr);
ok(approx(rep.revpar, 1666.67, 0.01), 'RevPAR 1666.67', rep.revpar);
ok(rep.byType.length === 1 && rep.byType[0].sold === 4, 'by-type breakdown', JSON.stringify(rep.byType));
// empty period
var rep0 = Hotel.occupancyReport('2027-01-01', '2027-01-08');
ok(rep0.occupancyPct === 0 && rep0.adr === 0 && rep0.revpar === 0 && rep0.revenue === 0, 'empty period = zeros');
// out_of_order excluded from inventory
Hotel.setRoomStatus(rb.id, 'out_of_order');
var rep1 = Hotel.occupancyReport('2026-11-10', '2026-11-13');
ok(rep1.rooms === 1 && rep1.availableNights === 3, 'out_of_order excluded from inventory', JSON.stringify(rep1.rooms));
Hotel.setRoomStatus(rb.id, 'available');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
