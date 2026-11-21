# VQ Hotel Manager

Built by [VisionQuantech](https://visionquantech.com) — AI agents, apps & tools for small businesses.

Offline-first, single-page **front-desk PMS for small hotels** (modeled on Cloudbeds' core workflows). No backend, no paid APIs — runs entirely in the browser with `localStorage` persistence.

## Features

- **Room status board** — color-coded chips: Available / Occupied / Dirty / Blocked / Out of order. One-tap actions per room.
- **Bookings calendar** — month grid with one row per room; click a free night to book, click a booked night for details. **Overbooking guard** blocks double-booking the same room/dates.
- **One-tap check-in / check-out** — records guest name, ID type/number, party size, expected checkout.
- **Automatic tariff plans** — per room type: weekday rate, weekend rate (Fri+Sat), seasonal date ranges, extra-bed charge. The right rate is picked automatically per night.
- **Occupancy report** — occupancy %, room-nights sold, revenue, ADR, RevPAR for any date range + per-room-type breakdown; printable.
- **GST-ready billing** — per-stay folio (nightly charges + extras − discount + GST; auto 12%/18% slab by tariff, editable) → printable tax invoice.
- **Housekeeping toggle** — one-tap Dirty → Clean from the board; checkout auto-marks the room Dirty.
- **Guest CRM lite** — repeat-guest flag, auto-fill from past stays, stay history + lifetime spend per guest.
- **Settings** — property name, default GST %, weekend definition.

## Run it

```bash
cd ~/workspace/biz-software/hotel-manager
python3 -m http.server 8080
# open http://localhost:8080
```

Or just double-click `index.html` — everything works from `file://` too. Data is stored in the browser's localStorage (per device/browser).

First run seeds a demo property (12 rooms, 3 room types, one repeat guest with a past stay, one arrival due today). Add your own rooms under **Rooms & Tariffs**.

## Tests

```bash
node --check app.js        # syntax
node test.js               # logic tests: tariffs, overbooking guard, check-in/out, invoice math, report math, housekeeping, repeat guests
node hotel-ui-smoke.js     # UI smoke test: stub-DOM drive of every view + full booking→check-in→invoice flow
```

## Stack

Plain HTML + CSS + vanilla JS. Zero dependencies. ~$0 to run.

## Out of scope (v1)

OTA/channel-manager sync, payment processing, dynamic pricing, multi-property, mobile apps.