import { cookies } from "next/headers";
import { current, enabled } from "../profiles.mjs";
import Arrival from "./Arrival";
import Collection from "../Collection";
import Script from "next/script";
import { order, check, live } from "../database.mjs";
import { isPaid, confirmationPath } from "../checkout.mjs";
import { label, usd, stamp } from "../pricing.mjs";
import ReceiptEffects from "./ReceiptEffects";
import "./receipt.css";

export const metadata = {
  title: "Order status · Velvet Paw Bakery",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: null },
};

async function verifiedOrder(id) {
  const saved = await order(id);
  if (saved?.status !== "pending") return saved;
  await check(saved);
  return order(id);
}

export default async function Confirmation({ searchParams }) {
  const { order: id } = await searchParams;
  const purchase = await verifiedOrder(id).catch(() => null);
  const user = enabled ? await current(await cookies()) : null;
  const status = purchase?.status;
  const paid = isPaid(status);
  const pending = status === "pending";
  const submitted = !!purchase?.intent;
  const phase = pending ? purchase.phase : null;
  const waiting = ["review", "proposed"].includes(phase);
  const title =
    {
      review: "Request received",
      proposed: "Review Taylor’s change",
      capturing: "Confirming payment",
      declining: "Releasing your hold",
      expiring: "Automatically declined",
    }[phase] ||
    {
      paid: "Payment confirmed",
      ready: "Ready for pickup",
      collected: "Picked up",
      pending: "Checking your card hold",
      refunded: "Payment refunded",
      expired: submitted ? "Automatically declined" : "Checkout expired",
      cancelled: submitted ? "Order declined" : "Checkout cancelled",
    }[status] ||
    "We couldn’t verify this order";
  return (
    <main className="receipt">
      <img
        src="/logo-circle.png"
        width="90"
        height="90"
        alt="Velvet Paw Bakery"
      />
      <p className="eyebrow">Velvet Paw Bakery{!live && " · Test order"}</p>
      <h1>{title}</h1>
      {waiting ? (
        <>
          <p>
            {phase === "review"
              ? "Taylor will review your request."
              : "Taylor can fulfill your order with the change below."}{" "}
            Your card has a temporary hold. Payment is collected only on
            approval.
          </p>
          <p>
            <strong>Approval due by {stamp(purchase.deadline)} Eastern.</strong>{" "}
            Without approval your order will be automatically declined and the
            hold released.
          </p>
        </>
      ) : (
        <p>
          {!purchase
            ? "Check your link or contact Taylor before trying again."
            : paid
              ? status === "collected"
                ? "Thank you for choosing Velvet Paw Bakery!"
                : live
                  ? "Your payment was collected. See your pickup details below."
                  : "Test order only. You can try the pickup steps below without making a trip."
              : status === "refunded"
                ? "A refund was recorded for this order."
                : phase === "expiring"
                  ? "The approval deadline passed. We’re releasing the card hold."
                  : pending
                    ? "We’ll check again automatically. Please don’t submit another order."
                    : submitted
                      ? (status === "expired"
                          ? "The approval deadline passed. "
                          : "") +
                        "Your card hold was released. No payment was collected."
                      : "Your basket is still available."}
        </p>
      )}
      {waiting && <Collection />}
      {purchase && (
        <>
          {purchase.proposal && (
            <section>
              <strong>Taylor’s proposed change</strong>
              <p>{purchase.proposal}</p>
              {purchase.original_start.getTime() !==
                purchase.starts_at.getTime() && (
                <p>
                  Original pickup ·{" "}
                  {label({
                    start: purchase.original_start,
                    end: purchase.original_end,
                  })}
                </p>
              )}
              <p>The total stays the same.</p>
            </section>
          )}
          <section aria-label="Order summary">
            <div className="receipt-row">
              <strong>Order #{id.slice(0, 8)}</strong>
              <span>
                {
                  {
                    ready: "Ready for pickup",
                    collected: "Picked up",
                    paid: "Paid",
                  }[status]
                }
              </span>
            </div>
            <p>
              Pickup · Westchase
              <br />
              {label({ start: purchase.starts_at, end: purchase.ends_at })}{" "}
              Eastern
            </p>
            {purchase.lines.map((line) => (
              <div className="receipt-row" key={line.product}>
                <span>
                  {line.portions} × {line.name}
                </span>
                <span>{usd(line.cents)}</span>
              </div>
            ))}
            {purchase.card_discount_cents > 0 && (
              <div className="receipt-row">
                <span>Business card (10% off)</span>
                <span>−{usd(purchase.card_discount_cents)}</span>
              </div>
            )}
            <div className="receipt-row receipt-total">
              <strong>{paid ? "Total paid" : "Order total"}</strong>
              <strong>{usd(purchase.total_cents)}</strong>
            </div>
          </section>
          {enabled && !user && (submitted || paid) && (
            <p>
              <a className="button" href="/profile">
                Save orders across devices · Create a profile
              </a>
            </p>
          )}
          <ReceiptEffects
            id={id}
            status={status}
            phase={phase}
            submitted={submitted}
            total={usd(purchase.total_cents)}
          />
          {(waiting ||
            status === "paid" ||
            status === "ready" ||
            phase === "capturing") && (
            <>
              <p>
                Save this private link. Enable alerts for order changes,
                automatic declines, arrival instructions 30 minutes before
                pickup and check-in at pickup time.
              </p>
              {process.env.VAPID_PUBLIC_KEY && (
                <>
                  <Script src="/alerts.js" />
                  <order-alerts
                    data-order={id}
                    data-key={process.env.VAPID_PUBLIC_KEY}
                  />
                </>
              )}
            </>
          )}
          {["paid", "ready"].includes(status) && (
            <Arrival
              key={id}
              id={id}
              arrivedAt={purchase.arrived_at}
              opens={stamp(purchase.checkin_opens)}
              available={purchase.can_arrive}
              closed={purchase.pickup_closed}
            />
          )}
        </>
      )}
      {pending && (
        <a className="button" href={confirmationPath(id)}>
          Refresh order status
        </a>
      )}
      <a className="button" href="/orders">
        My Orders
      </a>
      <a className="button" href="/#menu">
        Back to menu
      </a>
      <a className="contact-baker" href="mailto:tay@velvetpawbakery.com">
        Contact Taylor
      </a>
    </main>
  );
}
