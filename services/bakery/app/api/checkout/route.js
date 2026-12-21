import { cookies } from "next/headers";
import { current, enabled } from "../../profiles.mjs";
import { validCardToken } from "../../cardOffer.mjs";
import { checkoutParams } from "../../checkout.mjs";
import {
  live,
  shop,
  order,
  check,
  resolve,
  authorize,
  payments,
  attach,
  stripe,
  simulate,
  origin,
} from "../../database.mjs";
const fail = (error, status = 400) => Response.json({ error }, { status });
export async function POST(req) {
  if (
    !shop ||
    !origin ||
    req.headers.get("origin") !== origin ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return fail("Checkout unavailable", 403);
  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid request");
  const { slot, basket, email, total, action, id } = body;
  if (action) {
    const saved = await order(id);
    if (!saved) return fail("Unknown order");
    if (action === "arrive") {
      try {
        await payments.query("select bakery.check_in($1)", [saved.id]);
        return Response.json({ ok: true });
      } catch {
        return fail("Check-in is unavailable for this pickup.", 409);
      }
    }
    if (action === "approve" || action === "reject") {
      try {
        await payments.query("select bakery.customer_decision($1,$2)", [
          id,
          action === "approve",
        ]);
        return Response.json({ ok: true });
      } catch {
        return fail(
          "This proposal is no longer open. Refresh for the latest status.",
          409,
        );
      }
    }
    await check(saved, action === "cancel");
    if (
      action === "pay" &&
      simulate &&
      saved.checkout_session === "demo_" + id &&
      saved.review_at > new Date() &&
      saved.status === "pending"
    )
      await authorize(id, "demo_" + id);
    const {
      status,
      intent,
      total_cents,
      card_discount_cents,
      lines,
      starts_at,
      ends_at,
      checkout_session,
    } = await order(id);
    return Response.json({
      status,
      submitted: !!intent,
      total_cents,
      card_discount_cents,
      lines,
      starts_at,
      ends_at,
      demo: checkout_session === "demo_" + id,
    });
  }
  if (!stripe && !simulate) return fail("Checkout unavailable");
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    !/^\S+@\S+\.\S+$/.test(email) ||
    !Number.isSafeInteger(total)
  )
    return fail("Check your email and total.");
  const card = validCardToken(body.discount_token);
  if (
    body.discount_token != null &&
    (!card || !Number.isSafeInteger(body.subtotal))
  )
    return fail("Please scan the business card again to apply the discount.");
  const user = enabled ? await current(await cookies()) : null;
  if (enabled && card && user?.welcome !== "eligible")
    return fail(
      "Verify your phone and check first-order eligibility before using this offer.",
      409,
    );
  let purchase;
  try {
    purchase = (
      await shop.query(
        enabled
          ? "select bakery.profile_order($1,$2,$3,$4,$5,$6,$7) id"
          : card
            ? "select bakery.request_card_order($1,$2,$3,$4,$5) id"
            : "select bakery.request_order($1,$2,$3,$4) id",
        enabled
          ? [
              user?.id || null,
              slot,
              basket,
              email,
              card ? body.subtotal : total,
              total,
              card,
            ]
          : card
            ? [slot, basket, email, body.subtotal, total]
            : [slot, basket, email, total],
      )
    ).rows[0].id;
  } catch (error) {
    if (error.message === "welcome unavailable")
      return fail(
        "This discount is reserved or already used. Refresh to review your basket.",
        409,
      );
    if (error.message === "batch limit")
      return fail("Please coordinate orders over 6 batches with Taylor.", 409);
    if (error.message === "whole batches only")
      return fail("Choose a whole number of batches.", 409);
    if (error.message === "ordering paused")
      return fail("Taylor has paused new orders.", 409);
    if (error.message === "review cutoff")
      return fail(
        "Choose a pickup more than 2 hours away so Taylor can review this order.",
        409,
      );
    return fail(
      "Availability or pricing changed. Refresh and review your basket.",
      409,
    );
  }
  if (simulate) {
    await attach(purchase, "demo_" + purchase);
    return Response.json({ id: purchase });
  }
  const saved = await order(purchase);

  let session;
  try {
    session = await stripe.checkout.sessions.create(
      checkoutParams(saved, email, origin, live),
      { idempotencyKey: purchase },
    );
  } catch (e) {
    if (
      [
        "StripeInvalidRequestError",
        "StripeAuthenticationError",
        "StripePermissionError",
      ].includes(e.type)
    ) {
      await resolve(purchase, "cancelled");
      return fail("Stripe rejected the session. No stock was held.", 502);
    }
    return fail(
      "The payment request is uncertain. Contact Taylor before retrying. Reference " +
        purchase,
      502,
    );
  }
  if (session.amount_total !== saved.total_cents) {
    await stripe.checkout.sessions.expire(session.id);
    await resolve(purchase, "cancelled");
    return fail(
      "Stripe returned a different total. No payment was taken.",
      502,
    );
  }
  await attach(purchase, session.id);
  return Response.json({ url: session.url, id: purchase });
}
