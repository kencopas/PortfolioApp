"use client";
import { useEffect, useRef, useState } from "react";
import { batchRate, dateKey, usd, pickupLabel, stamp } from "./pricing.mjs";
import {
  count,
  batchReason,
  maxBatchQuantity,
  dayLabel,
  week,
  selection,
  unitLimit,
} from "./availability.mjs";
import Treat from "./Treat";

function compactHours(w) {
  const short = (value) =>
    stamp(value, true).replace(":00", "").replace(" ", "").toLowerCase();
  const start = short(w.start),
    end = short(w.end);
  return (
    (start.slice(-2) === end.slice(-2) ? start.slice(0, -2) : start) + "–" + end
  );
}

export function size(p, n, fresh = false) {
  const amount = n + " " + p.portion + (n === 1 ? "" : "s");
  if (!fresh || !p.planned_yield || n % p.planned_yield) return amount;
  const units = n / p.planned_yield;
  const unit =
    p.portion === "slice"
      ? units === 1
        ? "loaf"
        : "loaves"
      : units === 1
        ? "batch"
        : "batches";
  return units + " " + unit + " · " + amount;
}

function BatchPrice({ p }) {
  return (
    <p className="from batch-price">
      {batchRate(p)}{" "}
      <span>
        for a{" "}
        {p.portion === "slice"
          ? `loaf (${p.planned_yield} slices)`
          : `batch of ${p.planned_yield}`}
      </span>
    </p>
  );
}

function Picker({ p, line, chosen, add, locked, onlyItem, fresh }) {
  const initial = p.windows.find((w) => w.slot === chosen) || p.windows[0];
  const [slot, select] = useState(initial.slot);
  const w = p.windows.find((w) => w.slot === slot);
  const used = slot === chosen ? p.used : 0;
  const replacing = line && line.fresh !== fresh;
  const [qty, choose] = useState(
    line && !replacing
      ? String(line.fresh ? line.portions / p.planned_yield : line.portions)
      : "1",
  );
  const max = unitLimit(p, w, fresh, used);
  const selected = selection(p, w, fresh, Number(qty), used);
  const conflict = chosen && slot !== chosen && !onlyItem;
  const units = fresh
    ? p.portion === "slice"
      ? "loaves"
      : "batches"
    : p.portion + "s";
  return (
    <div className="picker">
      <label>
        Pickup date & time
        <select
          value={slot}
          onChange={(e) => {
            select(e.target.value);
            choose("1");
          }}
        >
          {p.windows.map((o) => (
            <option key={o.slot} value={o.slot}>
              {pickupLabel(o.start, o.end)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Number of {units}
        <input
          type="number"
          inputMode="numeric"
          required
          min="1"
          step="1"
          max={fresh ? maxBatchQuantity : max}
          value={qty}
          aria-invalid={!selected}
          onChange={(e) => choose(e.target.value)}
        />
      </label>
      {conflict ? (
        <small>
          Choose the same pickup as your basket or start a separate order.
        </small>
      ) : !max ? (
        <small>
          {fresh ? batchReason(p, w, used) : "Out of stock for this date"}
        </small>
      ) : !selected ? (
        <small role="alert">
          {!fresh && Number(qty) > max
            ? "Only " +
              size(p, max) +
              " " +
              (max === 1 ? "is" : "are") +
              " available for the selected date."
            : "Enter a whole number from 1 to " +
              (fresh ? maxBatchQuantity : max) +
              "."}
        </small>
      ) : (
        !fresh && <small>{max} available</small>
      )}
      {fresh && <BatchPrice p={p} />}
      {replacing && (
        <small>
          This replaces {size(p, line.portions, line.fresh)} in your basket.
        </small>
      )}
      <button
        className="order-add"
        disabled={locked || !selected || !!conflict}
        onClick={() => add(p.id, slot, { fresh, portions: selected.portions })}
      >
        {replacing
          ? "Replace in basket"
          : line
            ? "Update basket"
            : "Add to basket"}
        {selected ? " · " + usd(selected.cents) : ""}
      </button>
    </div>
  );
}

export function Product({ p, todayKey, ...props }) {
  const [open, setOpen] = useState(false);
  const first = p.windows[0];
  const fresh = props.fresh;
  return (
    <article className="product tile">
      <Treat product={p} />
      <div className="tile-body">
        <small className="category">{p.category}</small>
        <h3>{p.name}</h3>
        {first ? (
          <>
            <p className="next-date">
              {dayLabel(dateKey(first.start), todayKey)}
              {!fresh && " · " + count(first) + " in stock"}
            </p>
            {fresh && <BatchPrice p={p} />}
            {!fresh && (
              <p className="from">
                {usd(p.prices[1])} <span>for 1 {p.portion}</span>
              </p>
            )}
          </>
        ) : (
          <p>No pickups scheduled</p>
        )}
        <small>Allergens · {p.allergens?.join(", ") || "Ask Taylor"}</small>
        <button
          disabled={!first || props.locked}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {!first
            ? "Unavailable"
            : props.line
              ? "Edit selection"
              : "Choose options"}
        </button>
      </div>
      {open && props.canOpen && (
        <OrderDialog p={p} {...props} onClose={() => setOpen(false)} />
      )}
    </article>
  );
}
function ProductDetails({ p, ...props }) {
  const first = p.windows[0];
  return (
    <article className="product">
      <Treat product={p} />
      <h3>{p.name}</h3>
      <details>
        <summary>Prices & ingredients</summary>
        {Object.entries(p.prices)
          .filter(([q]) => !props.fresh || +q === p.planned_yield)
          .map(([q, v]) => (
            <small key={q}>
              {size(p, +q)} · {usd(v)}
            </small>
          ))}
        <small>
          {p.ingredients ||
            "Contact Taylor for ingredient details before ordering."}
        </small>
      </details>
      <small>
        Allergens · {p.allergens?.join(", ") || "Ask Taylor before ordering"}
      </small>
      {first && <Picker {...props} p={p} />}
    </article>
  );
}

export function OrderDialog({ p, onClose, add, ...props }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return (
    <dialog
      className="pickup-dialog"
      ref={dialog}
      onClose={onClose}
      aria-label={"Order " + p.name}
    >
      <button className="close" onClick={() => dialog.current.close()}>
        Close ×
      </button>
      <ProductDetails
        p={p}
        {...props}
        add={(...args) => {
          add(...args);
          dialog.current.close();
        }}
      />
    </dialog>
  );
}

export function Calendar({
  fresh,
  canOpen,
  todayKey,
  products,
  days,
  day,
  basket,
  chosen,
  add,
  locked,
}) {
  const [page, setPage] = useState(0);
  const weeks = [];
  for (const d of days) {
    if (!weeks.length || d > weeks.at(-1).at(-1)) weeks.push(week(d));
  }
  const index = Math.min(page, weeks.length - 1);
  const [selection, open] = useState(null);
  const dates = day ? [day] : weeks[index];
  const selected = products.find((p) => p.id === selection?.id);
  const windows = selected?.windows.filter(
    (w) => dateKey(w.start) === selection.day,
  );
  return (
    <div className="calendar">
      {!day && (
        <div className="range">
          <button disabled={!index} onClick={() => setPage(index - 1)}>
            ← Earlier
          </button>
          <strong>
            {dayLabel(dates[0], todayKey)} – {dayLabel(dates.at(-1), todayKey)}
          </strong>
          <button
            disabled={index === weeks.length - 1}
            onClick={() => setPage(index + 1)}
          >
            Later →
          </button>
        </div>
      )}
      <small>Choose a colored time to order. A dash means no pickup.</small>
      <div
        className="table-scroll"
        tabIndex={0}
        role="region"
        aria-label="Pickup availability"
      >
        <table>
          <thead>
            <tr>
              <th scope="col">Treat</th>
              {dates.map((d) => (
                <th scope="col" key={d}>
                  {dayLabel(d, todayKey).replace(", ", "\n")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.name}</th>
                {dates.map((d) => {
                  const slots = p.windows.filter((w) => dateKey(w.start) === d);
                  const type = fresh ? "Batches" : "Stock";
                  const times = slots
                    .map(
                      (w) => stamp(w.start, true) + " – " + stamp(w.end, true),
                    )
                    .join(", ");
                  return (
                    <td key={d}>
                      {slots.length ? (
                        <button
                          className={"cell " + type}
                          title={times}
                          aria-label={
                            p.name +
                            ", " +
                            dayLabel(d, todayKey) +
                            ", " +
                            type +
                            ", " +
                            times
                          }
                          onClick={() => open({ id: p.id, day: d })}
                        >
                          {fresh
                            ? "Batch"
                            : slots.length === 1
                              ? count(slots[0]) + " left"
                              : "In stock"}
                          <span>
                            {slots.length === 1
                              ? compactHours(slots[0])
                              : slots.length + " times"}
                          </span>
                        </button>
                      ) : (
                        "–"
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canOpen && windows?.length > 0 && (
        <OrderDialog
          fresh={fresh}
          p={{ ...selected, windows }}
          onlyItem={Object.keys(basket).length === 1 && !!basket[selected.id]}
          chosen={chosen}
          line={
            windows.some((w) => w.slot === chosen) ? basket[selected.id] : null
          }
          add={add}
          locked={locked}
          onClose={() => open(null)}
        />
      )}
    </div>
  );
}
