"use client";
import { useEffect, useState } from "react";
import { savedOrders, orderStatus } from "../orderHistory.mjs";
import { basketKey, confirmationPath } from "../checkout.mjs";
import { pickupLabel, usd } from "../pricing.mjs";

function Group({ title, orders, again }) {
  if (!orders.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      {orders.map((o) => {
        const change = o.status === "pending" && o.phase === "proposed";
        return (
          <article key={o.id}>
            <div className="order-meta">
              <strong className={change ? "needs-review" : ""}>
                {orderStatus(o)}
              </strong>
              <span>#{o.id.slice(0, 8)}</span>
            </div>
            <h3>{pickupLabel(o.starts_at, o.ends_at)} ET</h3>
            <ul>
              {o.lines.map((l) => (
                <li key={l.name}>
                  {l.portions} × {l.name}
                </li>
              ))}
            </ul>
            <div className="order-actions">
              <strong>{usd(o.total_cents)}</strong>
              <a className="button" href={confirmationPath(o.id)}>
                {change
                  ? "Review change"
                  : o.status === "ready"
                    ? "View pickup"
                    : "View order"}
              </a>
            </div>
            {!active(o) && (
              <button onClick={() => again(o.lines)}>Order again</button>
            )}
          </article>
        );
      })}
    </section>
  );
}

export default function OrderList() {
  function again(lines) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(basketKey) || "null");
      if (
        saved?.basket &&
        Object.keys(saved.basket).length &&
        !confirm(
          "Replace your current basket with available items from this order?",
        )
      )
        return;
      sessionStorage.setItem("vp-reorder", JSON.stringify(lines));
      location.assign("/#basket");
    } catch {
      setError("Browser storage is required to order again.");
    }
  }
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function refresh() {
      clearTimeout(timer);
      let ids;
      try {
        ids = savedOrders(localStorage);
      } catch {
        ids = [];
      }
      try {
        const rows = [];
        for (let i = 0; i < Math.max(1, ids.length); i += 50) {
          const response = await fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(ids.slice(i, i + 50)),
            signal: controller.signal,
          });
          if (!response.ok) throw Error();
          rows.push(...(await response.json()));
        }
        if (controller.signal.aborted) return;
        setOrders(
          [...new Map(rows.map((row) => [row.id, row])).values()].sort(
            (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
          ),
        );
        setError("");
        if (rows.some(active)) timer = setTimeout(refresh, 30000);
      } catch {
        if (!controller.signal.aborted)
          setError("Couldn’t refresh your orders. Please try again.");
      }
    }
    refresh();
    const update = () => {
      if (!document.hidden) retry((n) => n + 1);
    };
    window.addEventListener("storage", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("storage", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [attempt]);
  return (
    <>
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {!orders && !error && <p role="status">Checking your orders…</p>}
      {orders?.length === 0 && !error && (
        <section className="no-orders">
          <img src="/logo-circle.png" alt="" width="86" height="86" />
          <h2>No orders saved yet</h2>
          <p>Your first order will appear here once you submit it.</p>
        </section>
      )}
      {orders && (
        <>
          <Group title="Active orders" orders={orders.filter(active)} />
          <Group
            title="Past orders"
            again={again}
            orders={orders.filter((o) => !active(o)).reverse()}
          />
        </>
      )}
    </>
  );
}
const active = (o) => ["pending", "paid", "ready"].includes(o.status);
