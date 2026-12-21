const prefix = "vp-order:";
export const validId = (id) =>
  typeof id === "string" &&
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

// One key per private link so concurrent checkouts cannot overwrite one another.
export function rememberOrder(id) {
  if (!validId(id)) return;
  try {
    localStorage.setItem(prefix + id, "1");
  } catch {
    // Storage may be disabled. Keep the private confirmation link usable.
  }
}

export function savedOrders(storage) {
  const ids = [storage.getItem("vp-last-order")];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(prefix)) ids.push(key.slice(prefix.length));
  }
  return [...new Set(ids.filter(validId))];
}

export function orderStatus({ status, phase }) {
  if (status === "pending")
    return (
      {
        review: "Awaiting Taylor’s approval",
        proposed: "Change needs your approval",
        capturing: "Confirming payment",
        declining: "Releasing hold",
        expiring: "Automatically declined",
      }[phase] || "Request received"
    );
  return (
    {
      paid: "Confirmed",
      ready: "Ready for pickup",
      collected: "Picked up",
      refunded: "Refunded",
      cancelled: "Declined",
      expired: "Automatically declined",
    }[status] || "View status"
  );
}
