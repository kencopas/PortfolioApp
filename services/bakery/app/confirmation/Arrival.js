"use client";
import { useState } from "react";
import Collection from "../Collection";

export default function Arrival({ id, arrivedAt, opens, closed, available }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function arrive() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "arrive", id }),
      });
      if (!res.ok) throw Error();
      setSent(true);
    } catch {
      setError(
        "Check-in didn’t go through. Refresh this page or call Taylor at the gate.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="arrival" className="arrival">
      <h2>Arrival instructions</h2>
      <Collection />
      <ol>
        <li>
          At the gate, tap <strong>I’m here</strong> to let Taylor know you’ve
          arrived.
        </li>
        <li>Wait for the gate to open.</li>
        <li>
          Drive past the leasing office and park in front of{" "}
          <strong>Building 2</strong>, the first building on the left.
        </li>
      </ol>
      {arrivedAt || sent ? (
        <p role="status" className="checked-in">
          You’re checked in. Taylor can see you’re at the gate.
        </p>
      ) : available ? (
        <button className="button" disabled={busy} onClick={arrive}>
          {busy ? "Checking in…" : "I'm here"}
        </button>
      ) : (
        <p>
          {closed
            ? "Your pickup window has ended."
            : `Gate check-in opens ${opens} Eastern.`}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <a className="contact-baker" href="tel:+17276677911">
        Call Taylor · (727) 667-7911
      </a>
    </section>
  );
}
