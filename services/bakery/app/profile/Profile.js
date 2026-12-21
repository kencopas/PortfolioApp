"use client";
import { useState } from "react";
import { savedOrders } from "../orderHistory.mjs";

export default function Profile({ user, claim }) {
  const [channel, choose] = useState(
    !user || (claim && !user.phone) ? "sms" : "",
  );
  const [contact, setContact] = useState("");
  const [name, setName] = useState(user?.name || "");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const sms = channel === "sms";
  function change(method) {
    choose(method);
    setContact("");
    setCode("");
    setSent(false);
    warn("");
  }
  async function submit(action) {
    if (busy) return;
    setBusy(true);
    warn("");
    try {
      const data = { action };
      if (action === "send" || action === "check")
        Object.assign(data, { channel, contact, code });
      if (action === "save") data.name = name;
      if (action === "claim")
        data.ids = savedOrders(localStorage).slice(0, 100);
      const response = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        warn(result.error);
        return;
      }
      if (result.sent) {
        setSent(true);
        return;
      }
      if (action === "logout" || action === "delete") {
        try {
          for (const id of result.linked) {
            localStorage.removeItem("vp-order:" + id);
            if (localStorage.getItem("vp-last-order") === id)
              localStorage.removeItem("vp-last-order");
          }
          sessionStorage.removeItem("vp-card-offer");
          sessionStorage.removeItem("vp-reorder");
        } catch {
          // Server sign-out still succeeds when storage is disabled.
        }
        location.replace("/");
        return;
      }
      if (action === "claim") {
        location.assign("/orders");
        return;
      }
      if (
        claim &&
        ((action === "check" && sms) || (action === "save" && user.phone))
      ) {
        location.replace("/?welcome=1");
        return;
      }
      location.reload();
    } catch {
      warn("Couldn’t complete that request. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>
        {user
          ? user.name
            ? "Hello, " + user.name.split(" ")[0] + "."
            : "My profile"
          : "Welcome."}
      </h1>
      {!user && <p>Sign in or create a profile with a six-digit code.</p>}
      {user && !channel && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit("save");
            }}
          >
            <label>
              Your name
              <input
                autoComplete="name"
                value={name}
                required
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button disabled={busy} className="button">
              Save name
            </button>
          </form>
          {["sms", "email"].map((method) => (
            <div className="contact-line" key={method}>
              <span>
                {method === "sms"
                  ? user.phone || "Phone"
                  : user.email || "Email"}
              </span>
              <button onClick={() => change(method)}>
                {(method === "sms" ? user.phone : user.email)
                  ? "Change"
                  : "Verify"}
              </button>
            </div>
          ))}
          {claim && user.phone && (
            <a href="/?welcome=1">Return to your offer</a>
          )}
          <h2>Orders & alerts</h2>
          <p>
            <a href="/orders">My Orders</a> · Open an order to manage its pickup
            notifications on this device.
          </p>
          {user.email ? (
            <button disabled={busy} onClick={() => submit("claim")}>
              Import guest orders saved here for {user.email}
            </button>
          ) : (
            <p>
              Verify your checkout email to import guest orders saved on this
              device.
            </p>
          )}
          <hr />
          <small>
            Signing out removes profile orders from this browser. Guest links
            stay on this device.
          </small>
          <br />
          <button disabled={busy} onClick={() => submit("logout")}>
            Sign out
          </button>
          <details>
            <summary>Delete profile</summary>
            <p>
              This removes your profile and signs you out everywhere. Purchase
              records and discount eligibility history are retained. Private
              order links still work.
            </p>
            <button
              disabled={busy}
              onClick={() => {
                if (confirm("Permanently delete your profile?"))
                  submit("delete");
              }}
            >
              Permanently delete profile
            </button>
          </details>
        </>
      )}
      {channel && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(sent ? "check" : "send");
          }}
        >
          {!user && !sent && (
            <div className="methods">
              {["sms", "email"].map((method) => (
                <button
                  type="button"
                  key={method}
                  aria-pressed={channel === method}
                  onClick={() => change(method)}
                >
                  {method === "sms" ? "Phone" : "Email"}
                </button>
              ))}
            </div>
          )}
          {!sms && (
            <small>
              You can sign in with email. First-time discounts require a
              verified phone number.
            </small>
          )}
          {sent ? (
            <>
              <p>Enter the code sent to {contact}.</p>
              <label>
                Verification code
                <input
                  autoFocus
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  maxLength={6}
                  pattern="[0-9]{6}"
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <button type="button" onClick={() => change(channel)}>
                Change details or request another code
              </button>
            </>
          ) : (
            <>
              <label>
                {sms ? "US phone number" : "Email address"}
                <input
                  required
                  autoComplete={sms ? "tel" : "email"}
                  type={sms ? "tel" : "email"}
                  placeholder={sms ? "(813) 555-0123" : "you@example.com"}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                />
              </label>
              {sms && (
                <small>
                  By selecting Send code, you agree to receive a verification
                  text. Message and data rates may apply.
                </small>
              )}
            </>
          )}
          <button disabled={busy} className="button">
            {busy ? "Please wait…" : sent ? "Verify code" : "Send code"}
          </button>
          {user && (
            <button type="button" onClick={() => change("")}>
              Cancel
            </button>
          )}
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <p>
        <a href="/#menu">{user ? "Browse the menu" : "Continue as guest"}</a>
      </p>
    </>
  );
}
