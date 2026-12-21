import test from "node:test";
import assert from "node:assert/strict";
import { stripe, payments } from "./app/database.mjs";
import { POST } from "./app/api/webhook/route.js";

test("raw webhook signature, payment validation and duplicate delivery", async () => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const id = "00000000-0000-0000-0000-000000000001";
  const session = {
    id: "cs_test_local",
    livemode: false,
    payment_status: "paid",
    currency: "usd",
    amount_total: 1550,
    status: "complete",
    client_reference_id: id,
    metadata: { bakery_order: id },
  };
  const saved = { id, total_cents: 1550, status: "pending" };
  let paid = 0;
  payments.query = async (sql, args) => {
    if (sql.includes("select o.id")) return { rows: [saved] };
    if (sql.startsWith("update")) return { rowCount: 1 };
    assert.equal(sql, "select bakery.resolve($1,$2)");
    assert.deepEqual(args, [id, "paid"]);
    saved.status = "paid";
    paid++;
  };
  const deliver = (changes = {}, tamper = false) => {
    const payload = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { ...session, ...changes } },
    });
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return POST(
      new Request("http://localhost/api/webhook", {
        method: "POST",
        body: payload + (tamper ? " " : ""),
        headers: { "stripe-signature": sig },
      }),
    );
  };
  assert.equal((await deliver({}, true)).status, 400);
  for (const patch of [
    { amount_total: 1 },
    { currency: "eur" },
    { livemode: true },
    { client_reference_id: "other" },
  ])
    await assert.rejects(deliver(patch), /invalid payment/);
  assert.equal(paid, 0);
  assert.equal((await deliver()).status, 200);
  assert.equal((await deliver()).status, 200);
  assert.equal(paid, 1);
});

import { reconcile, settle } from "./app/database.mjs";
test("Authorize once, collect or release only after the decision", async () => {
  const id = "00000000-0000-0000-0000-000000000002";
  const saved = { id, total_cents: 1600, status: "pending", phase: "checkout" };
  const pi = {
    id: "pi_fixture",
    status: "requires_capture",
    currency: "usd",
    livemode: false,
    amount: 1600,
    amount_capturable: 1600,
    metadata: { bakery_order: id },
    capture_method: "manual",
    latest_charge: {
      payment_method_details: { card: { capture_before: 2000000000 } },
    },
  };
  let captures = 0,
    releases = 0;
  payments.query = async (sql, args) => {
    if (sql.includes("select o.id")) return { rows: [{ ...saved }] };
    if (sql.startsWith("update")) return { rowCount: 1 };
    if (sql.includes("authorize_order")) {
      assert.equal(args[2].getTime(), 2000000000000);
      saved.intent = args[1];
      saved.phase = "review";
      return;
    }
    assert.match(sql, /bakery.resolve/);
    saved.status = args[1];
  };
  stripe.paymentIntents.retrieve = async () => pi;
  stripe.paymentIntents.capture = async (_, params, opts) => {
    assert.equal(opts.idempotencyKey, "accept-" + id);
    captures++;
    return { ...pi, status: "succeeded", amount_received: 1600 };
  };
  stripe.paymentIntents.cancel = async () => {
    releases++;
    return { ...pi, status: "canceled" };
  };
  const session = {
    id: "cs_test_hold",
    client_reference_id: id,
    metadata: pi.metadata,
    amount_total: 1600,
    currency: "usd",
    livemode: false,
    status: "complete",
    payment_status: "unpaid",
    payment_intent: pi.id,
  };
  await reconcile(session);
  await reconcile(session);
  assert.equal(saved.phase, "review");
  assert.equal(saved.status, "pending");
  await settle({ ...saved, phase: "proposed" });
  assert.equal(captures + releases, 0);
  await settle({ ...saved, phase: "capturing" });
  assert.equal(saved.status, "paid");
  assert.equal(captures, 1);
  for (const [phase, status] of [
    ["declining", "cancelled"],
    ["expiring", "expired"],
  ]) {
    await settle({ ...saved, status: "pending", phase });
    assert.equal(saved.status, status);
  }
  assert.equal(releases, 2);
});

test("live mode rejects sandbox sessions and holds until a staff decision", async () => {
  const savedEnv = { ...process.env };
  try {
    Object.assign(process.env, {
      BAKERY_STRIPE_MODE: "live",
      BAKERY_ORIGIN: "https://velvetpawbakery.com",
      STRIPE_LIVE_SECRET_KEY: "sk_live_fixture",
    });
    const db = await import("./app/database.mjs?live-fixture");
    const id = "00000000-0000-0000-0000-000000000003";
    const saved = {
      id,
      total_cents: 3100,
      status: "pending",
      phase: "checkout",
    };
    db.payments.query = async (sql, args) => {
      if (sql.includes("select o.id")) return { rows: [{ ...saved }] };
      if (sql.startsWith("update")) return { rowCount: 1 };
      if (sql.includes("authorize_order")) {
        saved.intent = args[1];
        saved.phase = "review";
        return;
      }
      assert.match(sql, /bakery.resolve/);
      saved.status = args[1];
    };
    const pi = {
      id: "pi_fixture",
      metadata: { bakery_order: id },
      currency: "usd",
      amount: 3100,
      amount_capturable: 3100,
      livemode: true,
      capture_method: "manual",
      status: "requires_capture",
    };
    const session = {
      id: "cs_fixture",
      metadata: pi.metadata,
      currency: "usd",
      amount_total: 3100,
      client_reference_id: id,
      livemode: true,
      status: "complete",
      payment_intent: pi.id,
    };
    let captures = 0;
    db.stripe.paymentIntents.retrieve = async () => pi;
    db.stripe.paymentIntents.capture = async () => {
      captures++;
      return { ...pi, status: "succeeded", amount_received: 3100 };
    };
    await assert.rejects(
      db.reconcile({ ...session, livemode: false }),
      /invalid payment/,
    );
    await db.reconcile(session);
    await db.settle(saved);
    assert.equal(saved.phase, "review");
    assert.equal(captures, 0);
    await db.settle({ ...saved, phase: "capturing" });
    assert.equal(captures, 1);
    assert.equal(saved.status, "paid");
    process.env.BAKERY_ORIGIN = "http://localhost:3001";
    await assert.rejects(
      import("./app/database.mjs?bad-origin"),
      /Invalid production/,
    );
  } finally {
    for (const k of [
      "BAKERY_STRIPE_MODE",
      "BAKERY_ORIGIN",
      "STRIPE_LIVE_SECRET_KEY",
    ]) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  }
});
