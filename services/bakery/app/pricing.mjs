export const usd = (cents) => "$" + (cents / 100).toFixed(2);
export function batchRate(p) {
  const n = p.planned_yield;
  const cents = p.prices[n];
  const prefix = cents % n ? "≈ " : "";
  return prefix + usd(Math.round(cents / n)) + "/" + p.portion;
}

export function price(p, n, fresh) {
  if (fresh) return p.prices[n];
  return stockPrices(p, n)[n];
}
export function stockPrices(p, n) {
  const costs = [0];
  for (let i = 1; i <= n; i++)
    costs.push(
      Math.min(
        ...Object.entries(p.prices)
          .filter(([k]) => k <= i)
          .map(([k, v]) => v + costs[i - k]),
      ),
    );
  return costs;
}
export const zone = "America/New_York";
export const dateKey = (value) =>
  new Date(value).toLocaleDateString("en-CA", { timeZone: zone });
// Compare calendar days, since a Tampa day can be 23 or 25 hours long.
export function relativeDay(day, today = dateKey(new Date())) {
  if (day === today) return "Today";
  const next = new Date(today + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return day === next.toISOString().slice(0, 10) ? "Tomorrow" : null;
}

export function stamp(value, short = false, today) {
  const relative = !short && relativeDay(dateKey(value), today);
  if (relative) return relative + ", " + stamp(value, true);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    ...(short ? {} : { weekday: "short", month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}
export const label = (w) => stamp(w.start) + " – " + stamp(w.end, true);

// Compact labels keep both ends of the pickup time visible in mobile selects.
export function pickupLabel(start, end, today) {
  const compact = (value) =>
    stamp(value, false, today).replace(":00 ", " ").replace(", ", " ");
  if (dateKey(start) !== dateKey(end))
    return compact(start) + " – " + compact(end);
  const until = stamp(end, true).replace(":00 ", " ");
  const from = compact(start);
  return (
    (from.endsWith(until.slice(-2)) ? from.slice(0, -3) : from) + "–" + until
  );
}

export const cardDiscount = (subtotal) => Math.round(subtotal / 10);
