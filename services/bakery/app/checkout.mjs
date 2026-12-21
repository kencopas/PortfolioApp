import { address, pickupPolicy } from "./location.mjs";
export const basketKey = "vp-pickup-v1";
export const confirmationPath = (id) =>
  "/confirmation?order=" + encodeURIComponent(id);
export const isPaid = (status) =>
  ["paid", "ready", "collected"].includes(status);

export function checkoutParams(saved, email, origin, live = false) {
  const card = saved.card_discount_cents > 0;
  // The live coupon does not exist in the Stripe sandbox.
  const lines = card && !live
    ? [{ name: "Bakery order (10% off)", portions: 1, cents: saved.total_cents }]
    : saved.lines;
  const purchase = saved.id;
  const back = origin + "/?order=" + purchase;
  return {
    mode: "payment",
    allowed_payment_method_types: ["card"],
    payment_intent_data: {
      capture_method: "manual",
      metadata: { bakery_order: purchase },
    },
    custom_text: {
      submit: {
        message: `${pickupPolicy} Pickup at ${address}. We’ll place a temporary hold and collect payment only on acceptance.`,
      },
    },
    customer_email: email,
    client_reference_id: purchase,
    metadata: { bakery_order: purchase },
    expires_at: Math.floor(Date.now() / 1000) + 1810,
    ...(card && live ? { discounts: [{ coupon: "9xZCq3Bh" }] } : {}),
    line_items: lines.map((l) => ({
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: l.cents,
        product_data: { name: l.name + " × " + l.portions },
      },
    })),
    success_url: origin + confirmationPath(purchase),
    cancel_url: back + "&cancel=1#menu",
  };
}
