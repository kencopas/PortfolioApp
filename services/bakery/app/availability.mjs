import { dateKey, zone, relativeDay, price } from "./pricing.mjs";

export const dayLabel = (day, today) =>
  relativeDay(day, today) ??
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
    timeZone: zone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
export const count = (w) => w.ready + w.upcoming;
export const batchLimit = 6;
export const maxBatchQuantity = 20;
export const canBake = (p, w) =>
  Boolean(
    w?.minimum && p.planned_yield >= w.minimum && p.prices[p.planned_yield],
  );

export function availableProducts(
  items,
  category = "",
  day = "",
  fresh = null,
) {
  return items
    .filter((p) => !category || p.category === category)
    .map((p) => ({
      ...p,
      windows: p.windows
        .filter(
          (w) =>
            (!day || dateKey(w.start) === day) &&
            ((fresh !== true && count(w) > 0) ||
              (fresh !== false && canBake(p, w))),
        )
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
    }))
    .filter((p) => (!day && fresh === null) || p.windows.length)
    .sort(
      (a, b) =>
        (Date.parse(a.windows[0]?.start) || Infinity) -
          (Date.parse(b.windows[0]?.start) || Infinity) ||
        a.name.localeCompare(b.name, "en"),
    );
}

export function pickupDays(products) {
  return [
    ...new Set(products.flatMap((p) => p.windows.map((w) => dateKey(w.start)))),
  ].sort();
}

// Include gaps so that closed days never look like continuous availability.
export function week(first) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(first + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() + i);
    return date.toISOString().slice(0, 10);
  });
}

export function unitLimit(p, w, fresh, used = 0) {
  if (!w) return 0;
  if (!fresh) return Math.min(500, count(w));
  return canBake(p, w)
    ? Math.max(
        0,
        Math.min(
          maxBatchQuantity,
          w.capacity - used,
          Math.floor(500 / p.planned_yield),
        ),
      )
    : 0;
}

export function batchReason(p, w, used = 0) {
  if (!p.batchesEnabled || !p.planned_yield || !p.prices[p.planned_yield])
    return "Stock only";
  if (w.reviewClosed) return "2h notice required";
  if (w.capacity <= used) return "Fully booked";
  if (!w.minimum) return p.noticeHours + "h notice required";
  return unitLimit(p, w, true, used) ? "" : "Unavailable";
}

// Keep oversized batch requests editable so the customer can reduce them.
export function selection(p, w, fresh, units, used = 0) {
  const max = unitLimit(p, w, fresh, used);
  if (!Number.isSafeInteger(units) || units < 1 || (fresh && !canBake(p, w)))
    return null;
  if (!max || units > (fresh ? maxBatchQuantity : max)) return null;
  const portions = fresh ? units * p.planned_yield : units;
  const cents = fresh
    ? units * p.prices[p.planned_yield]
    : price(p, units, false);
  return Number.isSafeInteger(cents) && Number.isSafeInteger(portions)
    ? { fresh, portions, cents }
    : null;
}

export function usedBatches(items, basket, except) {
  return items.reduce((sum, p) => {
    const line = basket[p.id];
    return p.id !== except && line?.fresh && p.planned_yield
      ? sum + Math.ceil(line.portions / p.planned_yield)
      : sum;
  }, 0);
}

// Re-evaluate stock and shared production capacity when moving a whole basket.
export function basketWindows(items, basket, config, now = Date.now()) {
  const products = Object.keys(basket).map((id) =>
    items.find((p) => p.id === id),
  );
  if (!products.length || products.some((p) => !p)) return [];
  return products[0].windows.flatMap((window) => {
    let used = 0,
      total = 0,
      ready = true;
    for (const p of products) {
      const w = p.windows.find((o) => o.slot === window.slot);
      const { portions, fresh } = basket[p.id];
      const units = fresh ? portions / p.planned_yield : portions;
      if (
        !Number.isInteger(units) ||
        units < 1 ||
        units > unitLimit(p, w, fresh, used)
      )
        return [];
      if (fresh) used += units;
      if (fresh || portions > w.ready) ready = false;
      total += portions;
    }
    const auto =
      config.mode === "automatic" && ready && total < config.large_at;
    if (Date.parse(window.start) - now <= (auto ? 0 : 7200000)) return [];
    return [{ ...window, basket }];
  });
}

// Prefer the pickup that can fulfill the most original lines, then the earliest.
export function reorder(items, lines, config) {
  let best = null;
  const slots = new Map(
    items.flatMap((p) => p.windows.map((w) => [w.slot, w.start])),
  );
  for (const [slot] of [...slots].sort(
    (a, b) => Date.parse(a[1]) - Date.parse(b[1]),
  )) {
    const basket = {};
    const skipped = [];
    for (const { product, portions, fresh, name } of lines) {
      const p = items.find((item) => item.id === product);
      const w = p?.windows.find((window) => window.slot === slot);
      const units = fresh ? portions / p?.planned_yield : portions;
      const used = usedBatches(items, basket);
      const match = w && selection(p, w, fresh, units, used);
      if (
        !match ||
        (fresh && units + used > batchLimit) ||
        !basketWindows(
          items,
          { ...basket, [product]: { fresh, portions } },
          config,
        ).some((window) => window.slot === slot)
      ) {
        skipped.push(name);
        continue;
      }
      basket[product] = { fresh, portions };
    }
    if (
      skipped.length < lines.length &&
      (!best || skipped.length < best.skipped.length)
    )
      best = { slot, basket, skipped };
    if (!skipped.length) break;
  }
  return best;
}
