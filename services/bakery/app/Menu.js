"use client";
import { useEffect, useRef, useState } from "react";
import { InstallTip, useInstallTip } from "./InstallTip";
import { rememberOrder } from "./orderHistory.mjs";
import Collection from "./Collection";
import { useRouter } from "next/navigation";
import {
  cardDiscount,
  label,
  pickupLabel,
  dateKey,
  usd,
  stamp,
} from "./pricing.mjs";
import { Calendar, Product, size } from "./Pickup";
import {
  availableProducts,
  basketWindows,
  reorder,
  pickupDays,
  dayLabel,
  selection,
  unitLimit,
  batchLimit,
  usedBatches,
} from "./availability.mjs";
import { menu } from "./menu.mjs";
import { basketKey as key, confirmationPath, isPaid } from "./checkout.mjs";

const methodKey = "vp-shopping-method";
const methods = [
  {
    title: "Off the shelf",
    description:
      "Choose individual treats or slices from the stock available on your pickup day.",
  },
  {
    title: "Full batches",
    description:
      "Give Taylor advance notice to bake a whole batch or loaf just for you.",
  },
];

async function post(data) {
  const res = await fetch("/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error);
  return json;
}
export default function Menu({
  cardToken,
  welcome,
  profileEmail,
  items,
  config,
  mode,
  initialDay,
}) {
  // Hydrate with the server's Tampa date, then keep open tabs current.
  const [todayKey, setTodayKey] = useState(initialDay);
  useEffect(() => {
    const update = () => setTodayKey(dateKey(new Date()));
    update();
    const timer = setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const router = useRouter();
  const discountDialog = useRef(null);
  const eligible = welcome === "legacy" || welcome === "eligible";
  const [scanned, setScanned] = useState(cardToken);
  const offer = eligible ? scanned : null;
  useEffect(() => {
    const key = "vp-card-offer";
    const saved = sessionStorage.getItem(key);
    const returning =
      new URLSearchParams(location.search).has("welcome") && saved;
    if ((cardToken && cardToken !== saved) || returning) {
      if (cardToken) sessionStorage.setItem(key, cardToken);
      if (returning) history.replaceState(null, "", "/");
      discountDialog.current?.showModal();
    }
    setScanned(cardToken || saved);
  }, [cardToken]);
  const [cat, category] = useState(""),
    [day, filterDay] = useState(""),
    [calendar, setCalendar] = useState(false),
    [slot, pick] = useState(""),
    [basket, set] = useState({}),
    [email, contact] = useState(profileEmail),
    [receipt, show] = useState(null),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const all = availableProducts(items || []).map((p) => ({
    ...p,
    used: usedBatches(items, basket, p.id),
  }));
  const prompt = useRef(null);
  const tip = useInstallTip(Boolean(items));
  const [method, setMethod] = useState(null);
  const fresh =
    method === 1 ||
    (method === null &&
      !all.some((p) => p.windows.some((w) => w.ready + w.upcoming > 0)));
  const filtered = availableProducts(all, "", "", fresh);
  const days = pickupDays(filtered);
  const products = availableProducts(filtered, cat, day);
  function chooseMethod(index) {
    sessionStorage.setItem(methodKey, String(index));
    setMethod(index);
    prompt.current?.close();
    if (
      day &&
      !pickupDays(availableProducts(all, "", "", index === 1)).includes(day)
    ) {
      filterDay("");
      notify({
        title: "Showing all pickup days",
        detail:
          "No " +
          (index ? "full batches" : "individual treats") +
          " available that day.",
      });
    }
  }
  function firstInteraction(event) {
    if (method !== null || !prompt.current || event.target.closest("a")) return;
    if (
      event.target.closest("select") ||
      event.target.closest(".method-switch")
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
    prompt.current.showModal();
  }
  const chosen = Object.keys(basket).length ? slot : "";
  const current = items
    ?.flatMap((p) => p.windows)
    .find((w) => w.slot === chosen);

  const entries = Object.entries(basket);
  const [notice, notify] = useState(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  function save(next, title, detail = "", windowId = chosen) {
    notify({ title, detail });
    set(next);
    pick(windowId);
    sessionStorage.setItem(
      key,
      JSON.stringify({ slot: windowId, basket: next }),
    );
  }
  function add(id, windowId, line) {
    if (chosen && windowId !== chosen && !(basket[id] && entries.length === 1))
      return;
    const product = items.find((p) => p.id === id);
    if (day) {
      const pickup = product.windows.find((w) => w.slot === windowId);
      filterDay(dateKey(pickup.start));
    }
    save(
      { ...basket, [id]: line },
      basket[id] ? "Basket updated" : "Added to basket",
      product.name + " · " + size(product, line.portions, line.fresh),
      windowId,
    );
    warn("");
  }
  async function act(action, id) {
    notify(null);
    wait(true);
    warn("");
    try {
      const result = await post(
        action
          ? { action, id }
          : {
              slot: chosen,
              basket,
              email,
              subtotal,
              total,
              discount_token: offer,
            },
      );
      if (result.id) {
        rememberOrder(result.id);
        sessionStorage.setItem(
          key,
          JSON.stringify({ slot: chosen, basket, order: result.id }),
        );
      }
      if (result.url) {
        location.assign(result.url);
        return;
      }
      if (result.id) {
        history.replaceState(null, "", "/?order=" + result.id + "#menu");
        return await act("status", result.id);
      }
      if (
        result.submitted ||
        isPaid(result.status) ||
        result.status === "refunded"
      ) {
        location.replace(confirmationPath(id));
        return;
      }
      show({ ...result, id });
      requestAnimationFrame(() =>
        document.getElementById("basket")?.scrollIntoView(),
      );
      router.refresh();
    } catch (e) {
      warn(e.message);
      router.refresh();
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const remembered = sessionStorage.getItem(methodKey);
    if (remembered !== null) setMethod(Number(remembered));
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");
    if (saved && Object.keys(saved.basket).length) {
      set(saved.basket);
      pick(saved.slot);
    }
    const again = sessionStorage.getItem("vp-reorder");
    if (again && items) {
      sessionStorage.removeItem("vp-reorder");
      const result = reorder(items, JSON.parse(again), config);
      if (result) {
        save(
          result.basket,
          "Review your pickup and current prices",
          result.skipped.length
            ? "Unavailable: " + result.skipped.join(", ")
            : "",
          result.slot,
        );
      } else warn("No items from that order are available right now.");
    }
    const query = new URLSearchParams(location.search);
    if (query.has("order"))
      act(query.has("cancel") ? "cancel" : "status", query.get("order"));
    function plan() {
      if (!["#menu", "#plan", "#today"].includes(location.hash)) return;
      if (
        !tip.pending.current &&
        !tip.dialog.current?.open &&
        !discountDialog.current?.open &&
        !query.has("order") &&
        sessionStorage.getItem(methodKey) === null
      )
        prompt.current?.showModal();
      if (location.hash === "#menu") return;
      const today = location.hash === "#today";
      setCalendar(!today);
      filterDay(today ? dateKey(new Date()) : "");
      document.getElementById("menu")?.scrollIntoView();
      history.replaceState(
        null,
        "",
        location.pathname + location.search + "#menu",
      );
    }
    plan();
    window.addEventListener("hashchange", plan);
    return () => window.removeEventListener("hashchange", plan);
  }, []);
  const lines = entries.map(([id, l]) => {
    const p = items?.find((p) => p.id === id);
    const w = p?.windows.find((w) => w.slot === chosen);
    const used = usedBatches(all, basket, id);
    const step = l.fresh ? p?.planned_yield : 1;
    const units = l.portions / step;
    const match = selection(p, w, l.fresh, units, used);
    return {
      ...l,
      id,
      name: p?.name || id,
      quantity: p ? size(p, l.portions, l.fresh) : l.portions,
      inStock: !l.fresh && w?.ready >= l.portions,
      valid: !!match,
      p,
      step,
      units,
      max: unitLimit(p, w, l.fresh, used),
      cents: match?.cents ?? 0,
    };
  });
  const oversized = usedBatches(all, basket) > batchLimit;
  const overCapacity = lines.some((l) => l.fresh && l.units > l.max);
  const automatic =
    config.mode === "automatic" &&
    lines.every((l) => l.inStock) &&
    lines.reduce((sum, l) => sum + l.portions, 0) < config.large_at;
  const untilPickup = current ? new Date(current.start) - Date.now() : Infinity;
  const tooLate = !automatic && untilPickup <= 7200000;
  const pickups = basketWindows(all, basket, config);
  const subtotal = lines.reduce((a, l) => a + l.cents, 0);
  const discount = offer ? cardDiscount(subtotal) : 0;
  const total = subtotal - discount;
  return (
    <section id="menu" className="shop section">
      <dialog
        ref={discountDialog}
        className="pickup-dialog install-tip"
        aria-labelledby="discount-title"
        aria-describedby="discount-details"
      >
        <img src="/apple-touch-icon.png" width="64" height="64" alt="" />
        <h3 id="discount-title">
          {eligible
            ? "Your 10% discount is applied!"
            : welcome === "verify"
              ? "10% off your first order"
              : "Welcome offer unavailable"}
        </h3>
        <p id="discount-details">
          {eligible
            ? "Thanks for scanning our card. You’ll see your savings in your basket."
            : welcome === "verify"
              ? "Sign in or create a profile with a verified phone number to claim your discount."
              : "This offer is for first orders only. A pending order also reserves the discount."}
        </p>
        {welcome === "verify" && (
          <a className="button" href="/profile?claim=1">
            Claim my 10% off
          </a>
        )}
        <form method="dialog">
          <button className={welcome === "verify" ? "close" : "button"}>
            {welcome === "verify" ? "Maybe later" : "Got it"}
          </button>
        </form>
      </dialog>
      {items && <InstallTip tip={tip} />}
      {items && (
        <dialog
          className="pickup-dialog method-dialog"
          aria-labelledby="method-title"
          ref={prompt}
          onCancel={() => chooseMethod(0)}
        >
          <button className="close" onClick={() => chooseMethod(0)}>
            Close ×
          </button>
          <h3 id="method-title">How would you like to order?</h3>
          {methods.map(({ title, description }, index) => (
            <button
              key={title}
              className="method-choice"
              onClick={() => chooseMethod(index)}
            >
              <strong>{title}</strong>
              <span>{description}</span>
            </button>
          ))}
          <small>You can switch anytime on the menu.</small>
        </dialog>
      )}
      <div
        onClickCapture={firstInteraction}
        onMouseDownCapture={(e) => {
          if (e.target.closest("select")) firstInteraction(e);
        }}
        onKeyDownCapture={(e) => {
          if (
            e.target.closest("select") &&
            ["Enter", " ", "ArrowUp", "ArrowDown"].includes(e.key)
          )
            firstInteraction(e);
        }}
      >
        <p className="eyebrow">Westchase pickup · Eastern time</p>
        <h2>
          Our <em>menu.</em>
        </h2>
        {scanned && welcome === "verify" && (
          <a className="button" href="/profile?claim=1">
            Verify phone for 10% off your first order
          </a>
        )}
        {offer && <p role="status">Business card discount applied · 10% off</p>}
        <p className="test-note">
          {config.mode === "paused"
            ? "Ordering is paused. You can still browse the menu."
            : config.mode === "manual"
              ? "Taylor reviews every request. Choose pickup more than 2 hours ahead."
              : `In-stock orders under ${config.large_at} portions are accepted automatically. Taylor reviews other requests.`}{" "}
          {mode !== "live" && "Test orders only."}
        </p>
        {items && (
          <div className="browse">
            <div className="options" role="group" aria-label="Menu view">
              <button
                aria-pressed={!calendar}
                onClick={() => setCalendar(false)}
              >
                Menu
              </button>
              <button aria-pressed={calendar} onClick={() => setCalendar(true)}>
                Calendar
              </button>
            </div>
            <label>
              Pickup day
              <select value={day} onChange={(e) => filterDay(e.target.value)}>
                <option value="">Any day</option>
                {day && !days.includes(day) && (
                  <option value={day}>{dayLabel(day, todayKey)}</option>
                )}
                {days.map((d) => (
                  <option key={d} value={d}>
                    {dayLabel(d, todayKey)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="seasons">
          {["", ...menu.map((g) => g.category)].map((c) => (
            <button
              key={c}
              aria-pressed={cat === c}
              onClick={() => category(c)}
            >
              {c || "All treats"}
            </button>
          ))}
        </div>
        {items && (
          <div className="method-switch">
            <div className="options" role="group" aria-label="How to order">
              {methods.map(({ title }, index) => (
                <button
                  key={title}
                  aria-pressed={index === Number(fresh)}
                  onClick={() => chooseMethod(index)}
                >
                  {title}
                </button>
              ))}
            </div>
            <p aria-live="polite">{methods[Number(fresh)].description}</p>
          </div>
        )}
        {!items ? (
          menu
            .filter((g) => !cat || g.category === cat)
            .flatMap((g) => g.items)
            .map((p) => <p key={p.id}>{p.name}</p>)
        ) : !products.length ? (
          <p>
            {!days.length
              ? fresh
                ? "No full batches are available right now."
                : "Nothing is on the shelf right now."
              : "No pickups match this selection."}{" "}
            {!days.length ? (
              <button onClick={() => chooseMethod(fresh ? 0 : 1)}>
                Browse {methods[fresh ? 0 : 1].title.toLowerCase()}
              </button>
            ) : (
              <button
                onClick={() => {
                  category("");
                  filterDay("");
                }}
              >
                Show all treats
              </button>
            )}
          </p>
        ) : calendar && days.length ? (
          <Calendar
            fresh={fresh}
            canOpen={method !== null}
            todayKey={todayKey}
            key={String(fresh) + day + days[0]}
            products={products}
            days={days}
            day={day}
            chosen={chosen}
            add={add}
            basket={basket}
            locked={busy || !!receipt}
          />
        ) : (
          <div className="grid">
            {products.map((p) => (
              <Product
                fresh={fresh}
                canOpen={method !== null}
                todayKey={todayKey}
                key={[p.id, day, chosen, JSON.stringify(basket[p.id])].join(
                  ":",
                )}
                p={p}
                line={basket[p.id]}
                onlyItem={entries.length === 1 && !!basket[p.id]}
                chosen={chosen}
                add={add}
                locked={busy || !!receipt}
              />
            ))}
          </div>
        )}
      </div>
      {entries.length > 0 && !receipt && (
        <a className="mobile-total" href="#basket">
          View basket · {usd(total)} ↓
        </a>
      )}
      <aside id="basket" className="basket contact-card">
        <span className="contact-label">
          {mode === "live"
            ? "Secure checkout with Stripe"
            : mode === "demo"
              ? "Local payment simulator"
              : mode === "stripe"
                ? "Stripe test mode"
                : "Checkout offline"}
        </span>
        {receipt ? (
          <>
            <h3>
              {{
                expired: "Checkout expired",
                cancelled: "Checkout cancelled",
                pending: "Awaiting payment",
              }[receipt.status] || receipt.status}
            </h3>
            <p>{label({ start: receipt.starts_at, end: receipt.ends_at })}</p>
            {receipt.lines.map((l) => (
              <p key={l.product}>
                {l.name} × {l.portions} · {usd(l.cents)}
              </p>
            ))}
            {receipt.card_discount_cents > 0 && (
              <p>
                Business card (10% off) · −{usd(receipt.card_discount_cents)}
              </p>
            )}
            <p>Total · {usd(receipt.total_cents)}</p>
            {receipt.status === "pending" && (
              <>
                {receipt.demo && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => act("pay", receipt.id)}
                  >
                    Simulate card hold
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => act("cancel", receipt.id)}
                >
                  Cancel checkout
                </button>
              </>
            )}
            <button onClick={() => act("status", receipt.id)}>
              Refresh status
            </button>
            <button
              onClick={() => {
                show(null);
                history.replaceState(null, "", "/#menu");
              }}
            >
              Back to menu
            </button>
          </>
        ) : (
          <>
            <h3>Your basket</h3>
            <Collection />
            {entries.length > 0 && (
              <label>
                Pickup date & time
                <select
                  value={chosen}
                  disabled={busy || !pickups.length}
                  onChange={(e) => {
                    const w = pickups.find((o) => o.slot === e.target.value);
                    if (day) filterDay(dateKey(w.start));
                    save(w.basket, "Pickup updated", label(w), w.slot);
                    warn("");
                  }}
                >
                  {!pickups.some((w) => w.slot === chosen) && (
                    <option disabled value={chosen}>
                      Choose another pickup
                    </option>
                  )}
                  {pickups.map((w) => (
                    <option key={w.slot} value={w.slot}>
                      {pickupLabel(w.start, w.end)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!entries.length && (
              <p>Choose a treat to see pickup times and quantities.</p>
            )}
            {lines.map((l) => (
              <div className="basket-line" key={l.id}>
                {l.name}
                {l.valid && (
                  <div className="unit-row">
                    <button
                      disabled={busy || l.units <= 1}
                      aria-label={"Decrease " + l.name}
                      onClick={() =>
                        add(l.id, chosen, {
                          fresh: l.fresh,
                          portions: l.portions - l.step,
                        })
                      }
                    >
                      −
                    </button>
                    <span>
                      {l.quantity}
                      <strong>{usd(l.cents)}</strong>
                    </span>
                    <button
                      disabled={busy || l.units >= l.max}
                      aria-label={"Increase " + l.name}
                      onClick={() =>
                        add(l.id, chosen, {
                          fresh: l.fresh,
                          portions: l.portions + l.step,
                        })
                      }
                    >
                      +
                    </button>
                  </div>
                )}
                {!l.valid && (
                  <small>
                    {l.quantity} unavailable. Change the quantity or remove this
                    treat.
                  </small>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    const next = { ...basket };
                    delete next[l.id];
                    save(next, "Removed from basket", l.name);
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            {discount > 0 && (
              <div className="total">
                Business card (10% off) <span>−{usd(discount)}</span>
              </div>
            )}
            {discount > 0 && welcome !== "legacy" && (
              <button
                type="button"
                onClick={() => {
                  sessionStorage.removeItem("vp-card-offer");
                  setScanned(null);
                  const url = new URL(location.href);
                  url.searchParams.delete("discount_token");
                  history.replaceState(null, "", url);
                }}
              >
                Remove discount
              </button>
            )}
            <div className="total" aria-live="polite">
              Total <span>{usd(total)}</span>
            </div>
            {entries.length > 0 && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!oversized) act();
                }}
              >
                <label>
                  Contact email
                  <input
                    required
                    type="email"
                    value={email}
                    placeholder="you@example.com"
                    onChange={(e) => contact(e.target.value)}
                  />
                </label>
                <p>
                  Checkout places a temporary card hold. Payment is collected
                  only upon acceptance.{" "}
                  {current &&
                    (automatic
                      ? "This order qualifies for automatic acceptance."
                      : tooLate
                        ? "Choose a later pickup to allow two hours for approval."
                        : untilPickup <= 86400000
                          ? `Last-minute request. Taylor must approve by ${stamp(new Date(current.start).getTime() - 7200000)} Eastern, two hours before pickup, or your request will be automatically declined.`
                          : "Automatically declined after 48 hours or 24 hours before pickup, whichever comes first.")}
                </p>
                {overCapacity && !oversized && (
                  <p className="batch-warning" role="alert">
                    Choose another pickup or reduce the number of batches.
                  </p>
                )}
                {oversized && (
                  <p className="batch-warning" role="alert">
                    Orders over {batchLimit} batches must be coordinated with{" "}
                    <a href="tel:+17276677911">Taylor</a>.
                  </p>
                )}
                <button
                  className="button"
                  disabled={
                    oversized ||
                    overCapacity ||
                    tooLate ||
                    config.mode === "paused" ||
                    !total ||
                    lines.some((l) => !l.valid) ||
                    busy ||
                    mode === "offline"
                  }
                >
                  {config.mode === "paused"
                    ? "Ordering paused"
                    : busy
                      ? "Reserving…"
                      : mode === "demo"
                        ? "Try test checkout →"
                        : "Request order with Stripe ↗"}
                </button>
              </form>
            )}
            {entries.length > 0 && (
              <button
                disabled={busy}
                onClick={() => save({}, "Basket cleared")}
              >
                Clear basket
              </button>
            )}
          </>
        )}
        <a className="continue" href="#menu">
          Browse more treats ↑
        </a>
        {error && <p role="alert">{error}</p>}
      </aside>
      <div className="basket-notice" hidden={!notice}>
        <span className="checkmark" aria-hidden="true">
          ✓
        </span>
        <div role="status" aria-atomic="true">
          <strong>{notice?.title}</strong>
          {notice?.detail && <span>{notice.detail}</span>}
        </div>
        <button aria-label="Dismiss confirmation" onClick={() => notify(null)}>
          ×
        </button>
      </div>
    </section>
  );
}
