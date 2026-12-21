import * as webpush from "web-push";
import { confirmationPath } from "./app/checkout.mjs";

export function subscription(data) {
  const { endpoint, keys } = data;
  const url = new URL(endpoint);
  const allowed = [
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "web.push.apple.com",
  ];
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !(
      allowed.includes(url.hostname) ||
      url.hostname.endsWith(".notify.windows.com") ||
      url.hostname.endsWith(".push.apple.com")
    ) ||
    endpoint.length > 1800 ||
    !/^[\w-]{87}$/.test(keys?.p256dh) ||
    !/^[\w-]{22}$/.test(keys?.auth)
  )
    throw Error("Invalid subscription");
  return [
    endpoint,
    data.remove ? null : { p256dh: keys.p256dh, auth: keys.auth },
  ];
}
const messages = {
  reminder:
    "Your pickup starts soon. View arrival instructions before you leave.",
  pickup: "Your pickup window is open. Check in once you’re at the gate.",
  arrived: "A customer is at the gate. Open Orders to see their pickup.",
  new: "A new order needs your review.",
  automatic: "A new in-stock order qualified for automatic acceptance.",
  review: "Taylor has received your request.",
  proposed: "Taylor proposed a change. Review it before payment.",
  paid: "Order accepted and payment confirmed.",
  ready: "Your order is ready for pickup!",
  collected: "Pickup recorded. Thank you!",
  declined: "Order declined. Your card hold was released.",
  expiring:
    "Automatically declined. The approval deadline passed and the card hold is being released.",
  expired:
    "Automatically declined because the approval deadline passed. Your card hold was released.",
  cancelled: "Checkout cancelled.",
  refunded: "A refund was recorded for your order.",
};
export async function sendPush(db, send = webpush.sendNotification) {
  const publicKey = process.env.VAPID_PUBLIC_KEY,
    privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return;
  const { rows } = await db.query(`with claimed as (
 update bakery.deliveries set retry_at=now()+interval '2 minutes',attempts=attempts+1
 where id in (select id from bakery.deliveries where retry_at<=now() order by id limit 25 for update skip locked)
 returning *)
 select c.*,s.endpoint,s.keys,s.order_id from claimed c join bakery.subscriptions s on c.device=s.id`);
  await Promise.all(
    rows.map(async (d) => {
      const staff = !d.order_id;
      const arrival = d.event === "pickup" || d.event === "reminder";
      const ttl = d.expires_at
        ? Math.max(
            0,
            Math.min(3600, Math.floor((d.expires_at - Date.now()) / 1000)),
          )
        : 3600;
      const actions =
        d.event === "pickup"
          ? [{ action: "arrive", title: "I'm here" }]
          : d.event === "reminder"
            ? [{ action: "instructions", title: "View arrival instructions" }]
            : undefined;
      try {
        if (ttl > 0)
          await send(
            { endpoint: d.endpoint, keys: d.keys },
            JSON.stringify({
              title:
                (staff ? "Velvet Paw Kitchen" : "Velvet Paw Bakery") +
                " · #" +
                d.purchase.slice(0, 8),
              body: messages[d.event],
              url: staff
                ? "/?tab=orders" +
                  (d.event === "arrived" ? "#" + d.purchase : "")
                : confirmationPath(d.purchase) + (arrival ? "#arrival" : ""),
              actions,
              tag: d.purchase + (arrival ? "-pickup" : ""),
            }),
            {
              vapidDetails: {
                subject: "mailto:tay@velvetpawbakery.com",
                publicKey,
                privateKey,
              },
              timeout: 8000,
              TTL: ttl,
            },
          );
      } catch (e) {
        if ([404, 410].includes(e.statusCode))
          return db.query("delete from bakery.subscriptions where id=$1", [
            d.device,
          ]);
        console.error("Push delivery failed", e.statusCode || "network");
        if (d.attempts < 5) return;
      }
      await db.query("delete from bakery.deliveries where id=$1", [d.id]);
    }),
  );
}
