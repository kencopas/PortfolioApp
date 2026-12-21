import {
  payments,
  check,
  order,
  stripe,
  reconcile,
  settle,
} from "./app/database.mjs";
import { sendPush } from "./push.mjs";

async function processOrder(row) {
  const saved = await order(row.id);
  if (saved.intent) return settle(saved);
  if (saved.checkout_session) return check(saved);
  if (!stripe) return;
  for await (const session of stripe.checkout.sessions.list({
    created: {
      gte: Math.floor(row.created_at / 1000) - 60,
      lte: Math.floor(row.created_at / 1000) + 600,
    },
  })) {
    if (session.metadata?.bakery_order === row.id) return reconcile(session);
  }
}
async function sweep(tick) {
  const { rows } = await payments.query(
    `select id,created_at from bakery.orders where status='pending' and
 (phase in ('capturing','declining','expiring')
 or ($1 and intent is null and (checkout_session is not null or review_at<=now()))
 or ($2 and phase in ('review','proposed')))`,
    [tick % 6 === 0, tick % 120 === 0],
  );
  await Promise.all(
    rows.map((row) =>
      processOrder(row).catch(() =>
        console.error("Review pending order", row.id.slice(0, 8)),
      ),
    ),
  );
}
// A slow Stripe request must not delay the approval deadline or Web Push.
async function repeat(task, label) {
  let tick = 0;
  for (;;) {
    await task(tick++).catch(() => console.error(label + " unavailable"));
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}
await Promise.all([
  repeat(sweep, "Payment reconciliation"),
  repeat(async () => {
    await payments.query("select bakery.expire_requests()");
    await payments.query("select bakery.queue_pickups()");
    await sendPush(payments);
  }, "Order expiry or push delivery"),
]);
