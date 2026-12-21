import pg from "pg";
import Stripe from "stripe";
const pool = (url) =>
  url
    ? new pg.Pool({
        connectionString: url,
        max: 4,
        connectionTimeoutMillis: 3000,
      })
    : null;
export const shop = pool(process.env.DB_storefront);
export const payments = pool(process.env.DB_payments);
export const origin = process.env.BAKERY_ORIGIN;
export const live = process.env.BAKERY_STRIPE_MODE === "live";
// Live mode requires an explicit opt-in, a dedicated production key, and
// the production origin. Local preview and staging must stay sandboxed.
const key = live
  ? process.env.STRIPE_LIVE_SECRET_KEY
  : process.env.STRIPE_TEST_SECRET_KEY || process.env.STRIPE_SECRET_KEY;
if (
  live &&
  (origin !== "https://velvetpawbakery.com" || !key?.startsWith("sk_live_"))
)
  throw Error("Invalid production payment configuration");
export const stripe =
  live || key?.startsWith("sk_test_")
    ? new Stripe(key, { timeout: 10000 })
    : null;
export const simulate =
  !live &&
  !key &&
  process.env.LOCAL_SIMULATOR === "yes" &&
  origin === "http://localhost:3001";
export async function settings() {
  return shop
    ? (await shop.query("select mode,large_at from bakery.ordering")).rows[0]
    : { mode: "manual" };
}
export async function catalog(config) {
  if (!shop) return null;
  const result =
    await shop.query(`select p.*, (select json_object_agg(portions,cents) from bakery.prices where product=p.id) prices,
 (select json_agg(json_build_object('slot',s.id,'start',s.starts_at,'end',s.ends_at,'ready',a.ready,'upcoming',a.upcoming,'minimum',a.minimum_to_bake,'capacity',a.open_batches) order by s.starts_at) from bakery.availability a join bakery.slots s on s.id=a.slot where a.product=p.id) windows
 from bakery.products p where enabled order by name`);
  return result.rows.map(
    ({
      id,
      name,
      category,
      portion,
      photo_url,
      allergens,
      ingredients,
      prices,
      windows,
      planned_yield,
      fresh_minimum,
      notice_hours,
    }) => ({
      id,
      name,
      category,
      portion,
      photo_url,
      allergens,
      ingredients,
      prices,
      batchesEnabled: Boolean(fresh_minimum),
      noticeHours: notice_hours,
      windows: (windows || []).flatMap((w) => {
        if (
          new Date(w.start).getTime() > Date.now() + 7200000 ||
          config?.mode === "paused"
        )
          return [w];
        if (config?.mode !== "automatic" || !w.ready) return [];
        return [
          {
            ...w,
            ready: Math.min(w.ready, config.large_at - 1),
            upcoming: 0,
            minimum: null,
            reviewClosed: true,
          },
        ];
      }),
      planned_yield,
    }),
  );
}
export async function order(id) {
  if (
    !payments ||
    typeof id !== "string" ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
  )
    return null;
  return (
    await payments.query(
      `select o.id,case when exists(select from bakery.refunds r where r.order_id=o.id) then 'refunded' else status end status,total_cents,card_discount_cents,checkout_session,review_at,o.arrived_at,s.starts_at-interval '30 minutes' checkin_opens,
 now()>=s.starts_at-interval '30 minutes' and now()<s.ends_at can_arrive,now()>=s.ends_at pickup_closed,s.starts_at,s.ends_at,phase,intent,deadline,proposal,orig.starts_at original_start,orig.ends_at original_end,
 (select json_agg(l) from bakery.lines l where order_id=o.id) lines
 from bakery.orders o join bakery.slots s on s.id=o.slot left join bakery.slots orig on orig.id=o.original_slot where o.id=$1`,
      [id],
    )
  ).rows[0];
}
export async function resolve(id, status) {
  await payments.query("select bakery.resolve($1,$2)", [id, status]);
}
export async function attach(id, session) {
  const result = await payments.query(
    "update bakery.orders set checkout_session=$2 where id=$1 and (checkout_session is null or checkout_session=$2)",
    [id, session],
  );
  if (!result.rowCount) throw Error("session mismatch");
}
// A committed phase is the durable instruction. Network errors leave it
// untouched so the worker can reconcile the same intent after a restart.
function verifyIntent(pi, saved) {
  if (
    pi.livemode !== live ||
    pi.currency !== "usd" ||
    pi.amount !== saved.total_cents ||
    pi.metadata?.bakery_order !== saved.id ||
    pi.capture_method !== "manual" ||
    (saved.intent && pi.id !== saved.intent)
  )
    throw Error("invalid authorization");
}
export async function settle(saved) {
  if (saved?.status !== "pending" || !saved.intent) return;
  const { id, phase, intent } = saved;
  const capture = phase === "capturing";
  const release = ["declining", "expiring"].includes(phase);
  const cancelled = phase === "expiring" ? "expired" : "cancelled";
  if (
    simulate &&
    intent === "demo_" + id &&
    saved.checkout_session === intent
  ) {
    if (capture || release) await resolve(id, capture ? "paid" : cancelled);
    return;
  }
  let pi = await stripe.paymentIntents.retrieve(intent);
  verifyIntent(pi, saved);
  if (pi.status === "requires_capture") {
    if (capture) {
      if (pi.amount_capturable !== saved.total_cents)
        throw Error("authorization amount changed");
      pi = await stripe.paymentIntents.capture(
        intent,
        {},
        { idempotencyKey: "accept-" + id },
      );
    } else if (release)
      pi = await stripe.paymentIntents.cancel(
        intent,
        {},
        { idempotencyKey: "release-" + id },
      );
  }
  if (pi.status === "succeeded" && pi.amount_received === saved.total_cents)
    await resolve(id, "paid");
  else if (pi.status === "canceled") await resolve(id, cancelled);
}
export async function authorize(id, intent, until, authorizedAt) {
  await payments.query("select bakery.authorize_order($1,$2,$3,$4)", [
    id,
    intent,
    until ? new Date(until * 1000) : null,
    authorizedAt ? new Date(authorizedAt * 1000) : null,
  ]);
  const saved = await order(id);
  if (saved.phase !== "review")
    await settle(saved).catch(() =>
      console.error("Payment settlement queued for retry"),
    );
}
export async function reconcile(session) {
  const id = session.metadata?.bakery_order;
  if (!id) return;
  const saved = await order(id);
  if (
    !saved ||
    session.livemode !== live ||
    session.currency !== "usd" ||
    session.amount_total !== saved.total_cents ||
    session.client_reference_id !== id
  )
    throw Error("invalid payment");
  await attach(id, session.id);
  if (saved.status !== "pending") return;
  if (saved.intent) return;
  if (
    session.status === "complete" &&
    saved.phase === "checkout" &&
    session.payment_intent
  ) {
    const pi = await stripe.paymentIntents.retrieve(session.payment_intent, {
      expand: ["latest_charge"],
    });
    verifyIntent(pi, saved);
    if (
      pi.status === "requires_capture" &&
      pi.amount_capturable === saved.total_cents
    )
      await authorize(
        id,
        pi.id,
        pi.latest_charge?.payment_method_details?.card?.capture_before,
        pi.latest_charge?.created,
      );
    else if (pi.status === "canceled") await resolve(id, "cancelled");
    else if (
      pi.status === "succeeded" &&
      pi.amount_received === saved.total_cents
    )
      await resolve(id, "paid");
  } else if (
    !live &&
    !saved.phase &&
    session.status === "complete" &&
    session.payment_status === "paid"
  )
    await resolve(id, "paid");
  else if (session.status === "expired" && session.payment_status === "unpaid")
    await resolve(id, "expired");
}
export async function check(saved, cancel = false) {
  if (!saved || saved.status !== "pending") return;
  if (saved.intent) return;
  const sid = saved.checkout_session;
  if (simulate && sid?.startsWith("demo_")) {
    if (saved.review_at <= new Date()) await resolve(saved.id, "expired");
    else if (cancel) await resolve(saved.id, "cancelled");
  } else if (stripe && sid) {
    let session = await stripe.checkout.sessions.retrieve(sid);
    if (cancel && session.status === "open")
      session = await stripe.checkout.sessions.expire(sid);
    await reconcile(session);
  }
}
