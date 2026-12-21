self.addEventListener("push", (event) => {
  const { title, body, url, tag, actions } = event.data.json();
  const options = { body, data: url, tag, icon: "/apple-touch-icon.png" };
  if (actions) options.actions = actions;
  event.waitUntil(self.registration.showNotification(title, options));
});
async function openOrder(event) {
  const url = new URL(event.notification.data, self.location.origin);
  if (url.origin !== self.location.origin) return;
  // A normal tap only opens instructions. Only the explicit action checks in.
  if (event.action === "arrive" && url.pathname === "/confirmation") {
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "arrive",
          id: url.searchParams.get("order"),
        }),
      });
      if (!res.ok) throw Error();
    } catch {
      await self.registration.showNotification("Check-in didn’t go through", {
        body: "Open your pickup instructions to retry or call Taylor.",
        data: url.href,
      });
    }
  }
  await self.clients.openWindow(url.href);
}
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openOrder(event));
});
