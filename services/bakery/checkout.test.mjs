import assert from "node:assert/strict";
import test from "node:test";
import { checkoutParams } from "./app/checkout.mjs";
import { batchRate, price, dateKey } from "./app/pricing.mjs";
test("Stock uses exact-pack combinations, fresh uses listed tiers", () => {
  const p = { prices: { 1: 325, 3: 900, 6: 1600, 12: 3000 } };
  assert.equal(price(p, 5, false), 1550);
  assert.equal(price(p, 6, false), 1600);
  assert.equal(price(p, 5, true), undefined);
  assert.equal(price(p, 15, false), 3900);
});
test("Tampa calendar dates respect daylight saving", () => {
  assert.equal(dateKey("2026-12-19T04:30Z"), "2026-12-18");
  assert.equal(dateKey("2026-06-19T04:30Z"), "2026-06-19");
});
test("Stripe takes one frozen line total per flavor and identifies the order", () => {
  const p = checkoutParams(
    { id: "abc", lines: [{ name: "Cookies", portions: 5, cents: 1550 }] },
    "test@example.com",
    "http://localhost:3001",
  );
  assert.deepEqual(p.allowed_payment_method_types, ["card"]);
  assert.equal(p.payment_intent_data.capture_method, "manual");
  assert.equal(p.line_items[0].quantity, 1);
  assert.equal(p.line_items[0].price_data.unit_amount, 1550);
  assert.equal(p.metadata.bakery_order, "abc");
  assert.equal(p.success_url, "http://localhost:3001/confirmation?order=abc");
  assert.equal(p.cancel_url, "http://localhost:3001/?order=abc&cancel=1#menu");
});

import {
  availableProducts,
  pickupDays,
  week,
  canBake,
} from "./app/availability.mjs";
test("each item's first eligible Tampa pickup determines sort order and filtering", () => {
  const sample = {
    category: "Regular",
    planned_yield: 12,
    prices: { 1: 300, 6: 1600, 12: 3000 },
  };
  const early = {
    start: "2026-12-19T01:00Z",
    ready: 1,
    upcoming: 0,
    minimum: null,
  };
  const late = { ...early, start: "2026-12-21T21:00Z", ready: 0, minimum: 6 };
  const items = [
    { ...sample, name: "Cake", windows: [late, { ...early, ready: 0 }] },
    { ...sample, name: "Muffin", windows: [late, early] },
    { ...sample, name: "Brownie", windows: [] },
  ];
  const shelf = availableProducts(items, "", "", false);
  const batches = availableProducts(items, "", "", true);
  assert.deepEqual(pickupDays(shelf), ["2026-12-18"]);
  assert.deepEqual(pickupDays(batches), ["2026-12-21"]);
  assert.deepEqual(
    shelf.map((p) => p.name),
    ["Muffin"],
  );
  assert.equal(availableProducts(items, "", "2026-12-18", true).length, 0);
  const both = [{ ...sample, windows: [{ ...late, ready: 3 }] }];
  for (const fresh of [false, true])
    assert.equal(availableProducts(both, "", "", fresh).length, 1);
  const all = availableProducts(items);
  assert.deepEqual(
    all.map((p) => p.name),
    ["Muffin", "Cake", "Brownie"],
  );
  assert.deepEqual(pickupDays(all), ["2026-12-18", "2026-12-21"]);
  assert.deepEqual(
    availableProducts(items, "Regular", "2026-12-18").map((p) => p.name),
    ["Muffin"],
  );
  assert.equal(availableProducts(items, "Christmas").length, 0);
  assert.equal(canBake(sample, late), true);
  assert.equal(canBake(sample, early), false);
  assert.equal(week("2026-12-28")[6], "2027-01-03");
});

import { dollarsToCents } from "./admin/money.mjs";
test("staff price fields convert dollar amounts exactly and reject invalid prices", () => {
  for (const [value, cents] of [
    ["3.25", 325],
    ["19.9", 1990],
    ["12", 1200],
    ["0.01", 1],
    ["1.15", 115],
  ])
    assert.equal(dollarsToCents(value), cents);
  for (const bad of ["0", "", "1.005", "-2", "3e3", "$2", "21474836.48"])
    assert.throws(() => dollarsToCents(bad));
});

import { dayLabel } from "./app/availability.mjs";
import { pickupLabel, stamp, relativeDay } from "./app/pricing.mjs";
test("short pickup labels retain afternoon and noon boundaries", () => {
  assert.equal(
    pickupLabel("2026-12-19T21:00Z", "2026-12-19T23:00Z", "2026-12-16"),
    "Sat Dec 19, 4–6 PM",
  );
  assert.equal(
    pickupLabel("2026-12-19T16:15Z", "2026-12-19T18:30Z", "2026-12-16"),
    "Sat Dec 19, 11:15 AM–1:30 PM",
  );
});

test("relative pickup dates use Tampa days and preserve other labels", () => {
  const today = "2026-12-31";
  assert.equal(dayLabel(today, today), "Today");
  assert.equal(dayLabel("2027-01-01", today), "Tomorrow");
  assert.equal(dayLabel("2027-01-02", today), "Sat, Jan 2");
  assert.equal(stamp("2027-01-01T04:30Z", false, today), "Today, 11:30 PM");
  assert.equal(stamp("2027-01-01T05:30Z", false, today), "Tomorrow, 12:30 AM");
  assert.equal(
    pickupLabel("2027-01-01T21:00Z", "2027-01-01T23:00Z", today),
    "Tomorrow 4–6 PM",
  );
  assert.equal(relativeDay("2026-03-09", "2026-03-08"), "Tomorrow");
  assert.equal(relativeDay("2026-11-02", "2026-11-01"), "Tomorrow");
});

import {
  selection,
  unitLimit,
  usedBatches,
  batchLimit,
  batchReason,
} from "./app/availability.mjs";
test("individual stock, whole batches and the shared checkout limit", () => {
  const p = {
    id: "muffin",
    planned_yield: 12,
    prices: { 1: 350, 6: 1800, 12: 3300 },
  };
  const w = { ready: 8, upcoming: 0, minimum: 6, capacity: 10 };
  assert.equal(unitLimit(p, w, false), 8);
  for (const n of [0, 1.5, -1, 9])
    assert.equal(selection(p, w, false, n), null);
  assert.equal(selection(p, w, false, 8).portions, 8);
  assert.equal(selection(p, w, true, 0.5), null);
  assert.equal(selection(p, w, true, 20).portions, 240);
  assert.equal(selection(p, w, true, 21), null);
  assert.equal(unitLimit(p, { ...w, capacity: 30 }, true), 20);
  assert.equal(selection(p, w, true, 1, 10), null);
  const recipe = { ...p, batchesEnabled: true, noticeHours: 48 };
  assert.equal(batchReason(recipe, w), "");
  assert.equal(
    batchReason(recipe, { ...w, minimum: null }),
    "48h notice required",
  );
  assert.equal(batchReason(recipe, w, 10), "Fully booked");
  assert.equal(
    batchReason(recipe, { ...w, reviewClosed: true }),
    "2h notice required",
  );
  assert.equal(
    batchReason({ ...recipe, batchesEnabled: false }, w),
    "Stock only",
  );
  assert.deepEqual(selection(p, w, true, 2), {
    fresh: true,
    portions: 24,
    cents: 6600,
  });
  assert.equal(selection(p, { ...w, minimum: null }, true, 1), null);
  const cart = { muffin: selection(p, w, true, 7) };
  assert.ok(usedBatches([p], cart) > batchLimit);
  assert.equal(usedBatches([p], cart, "muffin"), 0);
  assert.equal(usedBatches([p], { muffin: { portions: 12, fresh: false } }), 0);
});
import { sendPush, subscription } from "./push.mjs";
import { generateVAPIDKeys, generateRequestDetails } from "web-push";
import { randomBytes } from "node:crypto";
test("Web Push encrypts the correct staff and customer links and rejects arbitrary hosts", async () => {
  const keys = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  const data = {
    endpoint: "https://fcm.googleapis.com/fcm/send/example",
    keys: {
      auth: randomBytes(16).toString("base64url"),
      p256dh: generateVAPIDKeys().publicKey,
    },
  };
  assert.throws(() =>
    subscription({ ...data, endpoint: "http://localhost:8083" }),
  );
  assert.deepEqual(subscription(data), [data.endpoint, data.keys]);
  const urls = [],
    removed = [];
  const db = {
    query: async (sql, args) => {
      if (sql.startsWith("delete")) return removed.push(args[0]);
      return {
        rows: [
          { ...data, id: 1, purchase: "fixture", event: "new", order_id: null },
          {
            ...data,
            id: 2,
            purchase: "fixture",
            event: "expiring",
            order_id: "fixture",
          },
        ],
      };
    },
  };
  await sendPush(db, async (sub, body, options) => {
    const request = generateRequestDetails(sub, body, options);
    assert(!request.body.includes("fixture"));
    const msg = JSON.parse(body);
    if (msg.url.startsWith("/confirmation"))
      assert.match(msg.body, /Automatically declined/);
    urls.push(msg.url);
  });
  assert.deepEqual(urls, ["/?tab=orders", "/confirmation?order=fixture"]);
  assert.deepEqual(removed, [1, 2]);
});

import vm from "node:vm";
import { readFileSync } from "node:fs";
test("Pickup notifications open directions and only an explicit arrival action checks in", async () => {
  const handlers = {},
    notifications = [],
    opened = [],
    requests = [];
  const self = {
    location: { origin: "https://example.test" },
    clients: { openWindow: async (url) => opened.push(url) },
    addEventListener: (event, fn) => (handlers[event] = fn),
    registration: {
      showNotification: async (title, options) =>
        notifications.push({ title, ...options, close() {} }),
    },
  };
  vm.runInNewContext(
    readFileSync(new URL("./public/sw.js", import.meta.url), "utf8"),
    {
      self,
      URL,
      fetch: async (url, options) => {
        requests.push([url, JSON.parse(options.body)]);
        return { ok: true };
      },
    },
  );
  const dispatch = (name, event) =>
    new Promise((resolve) => handlers[name]({ ...event, waitUntil: resolve }));
  const devices = ["reminder", "pickup", "arrived"].map((event, i) => ({
    event,
    id: i + 1,
    purchase: "order-id",
    order_id: i === 2 ? null : "order-id",
    expires_at: new Date(Date.now() + 60000),
  }));
  const db = { query: async () => ({ rows: devices }) };
  const vapid = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
  process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
  await sendPush(db, async (_, payload, options) => {
    assert(options.TTL <= 60);
    await dispatch("push", { data: { json: () => JSON.parse(payload) } });
  });
  const [reminder, pickup, staff] = notifications;
  assert.equal(reminder.actions[0].title, "View arrival instructions");
  assert.equal(pickup.actions[0].title, "I'm here");
  assert.equal(staff.data, "/?tab=orders#order-id");
  await dispatch("notificationclick", {
    notification: reminder,
    action: "instructions",
  });
  await dispatch("notificationclick", { notification: pickup, action: "" });
  assert.equal(requests.length, 0);
  assert.equal(
    opened[0],
    "https://example.test/confirmation?order=order-id#arrival",
  );
  await dispatch("notificationclick", {
    notification: pickup,
    action: "arrive",
  });
  assert.deepEqual(requests, [
    ["/api/checkout", { action: "arrive", id: "order-id" }],
  ]);
});

import { basketWindows } from "./app/availability.mjs";
test("changing pickup preserves quantities and checks combined capacity and approval time", () => {
  const w = {
    start: "2030-01-01T12:00Z",
    ready: 0,
    upcoming: 0,
    minimum: 6,
    capacity: 2,
  };
  const p = {
    planned_yield: 12,
    prices: { 1: 325, 6: 1600, 12: 3000 },
    windows: [
      { ...w, slot: "full" },
      { ...w, slot: "ok", capacity: 3 },
      { ...w, slot: "stock", ready: 24, capacity: 3 },
    ],
  };
  const items = [
    { ...p, id: "a" },
    { ...p, id: "b" },
  ];
  const cart = {
    a: { portions: 24, fresh: true },
    b: { portions: 12, fresh: true },
  };
  const cfg = { mode: "automatic", large_at: 24 };
  const windows = basketWindows(items, cart, cfg, 0);
  assert.deepEqual(
    windows.map((w) => w.slot),
    ["ok", "stock"],
  );
  assert.deepEqual(windows[1].basket.a, { portions: 24, fresh: true });
  assert.deepEqual(
    basketWindows(items, cart, cfg, Date.parse(w.start) - 3600000),
    [],
  );
});

test("batch rates use the recipe yield and flag rounded prices", () => {
  const p = { portion: "cookie", planned_yield: 12, prices: { 12: 3000 } };
  assert.equal(batchRate(p), "$2.50/cookie");
  assert.equal(batchRate({ ...p, prices: { 12: 2800 } }), "≈ $2.33/cookie");
  assert.equal(
    batchRate({ portion: "slice", planned_yield: 8, prices: { 8: 2300 } }),
    "≈ $2.88/slice",
  );
});

import { savedOrders, orderStatus } from "./app/orderHistory.mjs";
test("guest history combines the legacy link with valid saved orders only", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";
  const keys = [
    "vp-last-order",
    "vp-order:" + a,
    "vp-order:" + b,
    "vp-order:invalid",
    "vp-install-tip-seen",
  ];
  const storage = {
    length: keys.length,
    key: (i) => keys[i],
    getItem: (k) => (k === "vp-last-order" ? a : null),
  };
  assert.deepEqual(savedOrders(storage), [a, b]);
  assert.equal(
    orderStatus({ status: "pending", phase: "proposed" }),
    "Change needs your approval",
  );
  assert.equal(
    orderStatus({ status: "collected", phase: "capturing" }),
    "Picked up",
  );
});

import { cardDiscount } from "./app/pricing.mjs";
import { validCardToken } from "./app/cardOffer.mjs";

test("Card offer rejects malformed tokens and rounds the basket discount once", () => {
  for (const token of [undefined, null, [], "card", "0".repeat(32)])
    assert.equal(validCardToken(token), false);
  assert.equal(cardDiscount(375), 38);
  assert.equal(cardDiscount(375 + 375), 75);
  assert.equal(cardDiscount(3100), 310);
});

test("Only live card orders use the live coupon and preserve full line prices", () => {
  const saved = {
    id: "abc",
    lines: [{ name: "Cookies", portions: 12, cents: 3100 }],
    total_cents: 2790,
    card_discount_cents: 310,
  };
  const params = (live) => checkoutParams(saved, "a@example.com", "https://example.com", live);
  assert.deepEqual(params(true).discounts, [{ coupon: "9xZCq3Bh" }]);
  assert.equal(params(true).line_items[0].price_data.unit_amount, 3100);
  assert.equal(params(false).discounts, undefined);
  assert.equal(params(false).line_items[0].price_data.unit_amount, 2790);
  saved.card_discount_cents = 0;
  saved.total_cents = 3100;
  assert.equal(params(true).discounts, undefined);
  assert.equal(params(false).line_items[0].price_data.unit_amount, 3100);
});
