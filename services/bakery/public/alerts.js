customElements.define(
  "order-alerts",
  class extends HTMLElement {
    connectedCallback() {
      const info = document.createElement("p");
      info.setAttribute("role", "status");
      this.replaceChildren(info);
      if (
        !window.isSecureContext ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        info.textContent =
          "Notifications need HTTPS or localhost. On iPhone, add this site to your Home Screen and open it there.";
        return;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button";
      const id = this.dataset.order || "";
      const key = "alerts-" + (id || "kitchen");
      const update = () =>
        (button.textContent = localStorage.getItem(key)
          ? "Turn off notifications"
          : id
            ? "Notify me about this order & pickup"
            : "Notify me of orders & arrivals");
      update();
      this.prepend(button);
      button.onclick = async () => {
        button.disabled = true;
        try {
          const remove = !!localStorage.getItem(key);
          if (
            !remove &&
            (await Notification.requestPermission()) !== "granted"
          ) {
            info.textContent =
              "Allow notifications in browser settings to receive alerts.";
            return;
          }
          await navigator.serviceWorker.register("/sw.js");
          const reg = await navigator.serviceWorker.ready;
          let sub = await reg.pushManager.getSubscription();
          if (!sub && !remove)
            sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: this.dataset.key,
            });
          if (sub) {
            const response = await fetch("/api/push", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ...sub.toJSON(), remove, id }),
            });
            if (!response.ok) throw Error();
          }
          if (remove) localStorage.removeItem(key);
          else localStorage.setItem(key, "1");
          info.textContent = remove
            ? "Notifications off."
            : "Notifications on for this device.";
          update();
        } catch {
          info.textContent =
            "Couldn’t update notifications. Refresh and try again.";
        } finally {
          button.disabled = false;
        }
      };
    }
  },
);

// Keep the kitchen’s arrival list current without interrupting a form.
const arrivals = document.getElementById("arrivals");
if (arrivals) {
  let previous = "";
  async function refreshArrivals() {
    if (document.hidden) return;
    try {
      const res = await fetch("/api/arrivals");
      if (res.status === 401) {
        arrivals.textContent = "Sign in again to see arrivals.";
        return;
      }
      if (!res.ok) return;
      const ids = await res.json();
      if (previous === JSON.stringify(ids)) return;
      previous = JSON.stringify(ids);
      arrivals.replaceChildren(
        ...ids.map((id) => {
          const a = document.createElement("a");
          a.href = "/?tab=orders#" + id;
          a.className = "gate";
          a.textContent = "At the gate · Order #" + id.slice(0, 8) + " →";
          return a;
        }),
      );
    } catch {
      /* Keep the last successful list until connectivity returns. */
    }
  }
  document.addEventListener("visibilitychange", refreshArrivals);
  setInterval(refreshArrivals, 10000);
}
