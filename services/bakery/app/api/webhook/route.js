import { stripe, reconcile, live } from "../../database.mjs";
const signingSecret = live
  ? process.env.STRIPE_LIVE_WEBHOOK_SECRET
  : process.env.STRIPE_TEST_WEBHOOK_SECRET || process.env.STRIPE_WEBHOOK_SECRET;
export async function POST(req) {
  if (!stripe || !signingSecret) return new Response(null, { status: 503 });
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      await req.text(),
      req.headers.get("stripe-signature"),
      signingSecret,
    );
  } catch {
    return new Response(null, { status: 400 });
  }
  if (
    ["checkout.session.completed", "checkout.session.expired"].includes(
      event.type,
    )
  )
    await reconcile(event.data.object);
  return Response.json({ received: true });
}
