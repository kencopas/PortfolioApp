"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { rememberOrder } from "../orderHistory.mjs";
import { basketKey, isPaid } from "../checkout.mjs";

export default function ReceiptEffects({
  id,
  status,
  phase,
  submitted,
  total,
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (submitted || isPaid(status) || status === "refunded") {
      const saved = JSON.parse(sessionStorage.getItem(basketKey) || "null");
      if (saved?.order === id) sessionStorage.removeItem(basketKey);
      rememberOrder(id);
    }
    if (!["pending", "paid", "ready"].includes(status)) return;
    const refresh = () => {
      if (!document.hidden) router.refresh();
    };
    const timer = setInterval(
      refresh,
      status === "pending" && !["review", "proposed"].includes(phase)
        ? 4000
        : 15000,
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id, status, phase, submitted, router]);
  async function decide(action) {
    setBusy(true);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!response.ok) throw Error();
    } catch {
      setError(
        "Couldn’t confirm this change. Check the latest order status before trying again.",
      );
      setBusy(false);
    }
    router.refresh();
  }
  if (phase !== "proposed" || status !== "pending") return null;
  return (
    <>
      <button
        className="button"
        disabled={busy}
        onClick={() => decide("approve")}
      >
        Approve & pay {total}
      </button>
      <button
        className="button"
        disabled={busy}
        onClick={() => decide("reject")}
      >
        Decline & release hold
      </button>
      <p role="alert">{error}</p>
    </>
  );
}
