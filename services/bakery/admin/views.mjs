import { readFileSync } from "node:fs";
import { address, pickupPolicy } from "../app/location.mjs";
import { stamp, usd, dateKey } from "../app/pricing.mjs";
import { dayLabel } from "../app/availability.mjs";
const style = readFileSync(new URL("./kitchen.css", import.meta.url), "utf8");
const logo = readFileSync(
  new URL("../public/favicon.png", import.meta.url),
  "base64",
);
const brand = `<div class="brand"><img alt="" width="44" height="44" src="data:image/png;base64,${logo}"><div>Velvet Paw<small>Bakery kitchen</small></div></div>`;
export const layout = (html) =>
  `<!doctype html><html lang="en"><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><script defer src="/alerts.js"></script><script defer src="/batch.js"></script><title>Kitchen · Velvet Paw Bakery</title><style>${style}</style></head><body>${html}</body></html>`;
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const field = (name, title, value = "", type = "text", attrs = "") =>
  `<label>${title}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const number = (name, title, value, min = 0) =>
  field(
    name,
    title,
    value,
    "number",
    `min="${min}" inputmode="numeric" required`,
  );
const check = (name, title, value) =>
  `<label class="check"><input type=checkbox name="${name}" ${value ? "checked" : ""}>${title}</label>`;
const form = (action, content, title, id = "") =>
  `<form method=post><input type=hidden name=action value="${action}"><input type=hidden name=id value="${esc(id)}">${content}<button>${title}</button></form>`;
const note = (text) => `<p class="note">${text}</p>`;
const pill = (text, tone = "") => `<span class="pill ${tone}">${text}</span>`;
const link = (tab, title) =>
  `<a class="secondary" href="/?tab=${tab}">${title}</a>`;
const panel = (title, sub, content, id = "") =>
  `<details id="${esc(id)}"><summary><span>${title}${sub ? "<small>" + sub + "</small>" : ""}</span></summary>${content}</details>`;
const pair = (content) => `<div class="pair">${content}</div>`;
const range = (s) =>
  stamp(s.starts_at) +
  " – " +
  stamp(s.ends_at, dateKey(s.starts_at) === dateKey(s.ends_at));
const section = (title, body) =>
  `<fieldset><legend>${title}</legend>${body}</fieldset>`;
export const login = (message = "") =>
  `<main class="login"><article>${brand}<h1>Staff sign-in</h1>${message ? note(message) : ""}${form("login", field("code", "Kitchen access code", "", "password", 'required autocomplete="current-password"'), "Sign in")}</article></main>`;
const tabs = {
  today: ["Today", "M3 10 12 3l9 7v11h-7v-7h-4v7H3Z"],
  orders: ["Orders", "M5 5h14v16H5ZM9 3h6v4H9ZM9 12h6M9 16h4"],
  batches: [
    "Batches",
    "M5 15a5 5 0 0 1 1-10 7 7 0 0 1 12 0 5 5 0 0 1 1 10v6H5ZM5 17h14",
  ],
  menu: ["Menu", "M4 4h16v16H4ZM8 4v16M12 9h5M12 13h4"],
  calendar: ["Pickups", "M3 5h18v16H3ZM3 10h18M8 3v4M16 3v4M8 15h2M14 15h2"],
};
const navigation = (tab) =>
  `<nav aria-label="Kitchen">${Object.entries(tabs)
    .map(
      ([id, [title, path]]) =>
        `<a href="/?tab=${id}" ${id === tab ? 'aria-current="page"' : ""}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${title}</a>`,
    )
    .join("")}</nav>`;
function amount(p, n) {
  if (p.portion === "slice" && n === 4) return "Half loaf (4 slices)";
  if (p.portion === "slice" && n === 8) return "Full loaf (8 slices)";
  return n + " " + esc(p.portion) + (n === 1 ? "" : "s");
}
function product(p) {
  const tiers = Object.entries(p.prices);
  const prices = tiers
    .map(
      ([q, v]) =>
        `<label>${amount(p, +q)}<span class="money"><span aria-hidden="true">$</span><input type="number" step="0.01" min="0.01" max="21474836.47" inputmode="decimal" required name="price${q}" value="${(v / 100).toFixed(2)}"></span></label>`,
    )
    .join("");
  const dates = ["ord_from", "ord_to", "pick_from", "pick_to"]
    .map((k, i) =>
      field(
        k,
        [
          "First order date",
          "Last order date",
          "First pickup date",
          "Last pickup date",
        ][i],
        p[k],
        "date",
      ),
    )
    .join("");
  return panel(
    esc(p.name),
    `${esc(p.category)} · ${usd(p.prices[1])} per ${esc(p.portion)} · ${p.enabled ? "Listed" : "Hidden"}`,
    form(
      "product",
      check("enabled", "Show on the menu", p.enabled) +
        section(
          "Prices in dollars",
          note("Enter the total price for each size.") + pair(prices),
        ) +
        section(
          "Fresh orders",
          check("whole_batches", "Offer whole batches", !!p.fresh_minimum) +
            field(
              "yield",
              "How many " + esc(p.portion) + "s does one batch make?",
              p.planned_yield,
              "number",
              'min="1" inputmode="numeric"',
            ) +
            number("hours", "Hours needed before pickup", p.notice_hours) +
            note(
              "Use a batch size listed in Prices. Customers can order up to six whole batches online.",
            ),
        ) +
        section(
          "Product details",
          field("ingredients", "Ingredients", p.ingredients) +
            field(
              "allergens",
              "Allergens",
              p.allergens?.join(", "),
              "text",
              'placeholder="Milk, eggs, wheat"',
            ) +
            note("Separate allergens with commas.") +
            field(
              "photo",
              "Photo link",
              p.photo_url,
              "url",
              'pattern="https://.+" placeholder="https://…"',
            ),
        ) +
        section(
          "Seasonal availability",
          note(
            "Leave dates blank to sell year-round. Both end dates are included.",
          ) + dates,
        ),
      "Save menu item",
      p.id,
    ),
    p.id,
  );
}
const limits = (s) =>
  pair(
    number("max_orders", "Max. orders", s?.max_orders ?? 20, 1) +
      number("max_batches", "Max. new batches", s?.max_batches ?? 10),
  ) +
  note(
    "Limits apply to this pickup time. Set new batches to 0 to sell existing stock only.",
  );
function calendar(slots) {
  return (
    panel(
      "Add a pickup time",
      "",
      form(
        "slot",
        field("start", "Pickup starts", "", "datetime-local", "required") +
          field("end", "Pickup ends", "", "datetime-local", "required") +
          limits(),
        "Add pickup time",
      ),
      "new",
    ) +
    slots
      .map((s) =>
        panel(
          range(s),
          s.closed
            ? "Closed to new orders"
            : `Up to ${s.max_orders} orders · ${s.max_batches} new batches`,
          form(
            "limits",
            limits(s) + check("closed", "Stop accepting new orders", s.closed),
            "Save pickup limits",
            s.id,
          ),
          s.id,
        ),
      )
      .join("")
  );
}
const bakeTime = (planned) =>
  field(
    "bake",
    planned ? "Ready by (Tampa time)" : "When did baking finish?",
    "",
    "datetime-local",
    "required",
  );

function scheduleBatch(products) {
  const create = form(
    "batch",
    `<label>What are you baking?<select name="product" required>
 <option value="">Choose a treat</option>
 ${products.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}
 </select></label>` +
      field(
        "yield",
        "Total batch size (pieces or slices)",
        "",
        "number",
        'min="1" step="1" inputmode="numeric" required',
      ) +
      note(
        "Count the full batch, including any already sold. A loaf is 8 slices.",
      ) +
      field(
        "sold",
        "Already sold (optional)",
        "",
        "number",
        'min="0" step="1" inputmode="numeric" placeholder="0"',
      ) +
      note(
        "Only count sales made outside the website. Online orders are already tracked.",
      ) +
      '<output aria-live="polite"></output>' +
      bakeTime(true) +
      note(
        "We’ll estimate the sell-by time from the treat and when it’s ready. Only pickups within that time will be offered.",
      ),
    "Schedule batch",
  );
  return panel("I'm baking something!", "", create, "new");
}

function batchPanel(b, now) {
  const planned = b.state === "confirmed";
  const info = planned
    ? `${b.planned} to bake · ${b.remaining} available · ${b.bake_at < now ? "Overdue" : "Ready by"} ${stamp(b.bake_at)}`
    : `${b.shortfall > 0 ? "Short by " + b.shortfall : b.remaining + " left"} · Sell by ${stamp(b.sell_by)}`;
  const action = planned
    ? form(
        "yield",
        number("yield", "Total usable pieces or slices baked", b.planned) +
          note(
            "Include sold and reserved portions. We’ll subtract them automatically.",
          ) +
          bakeTime(false),
        "Mark as baked",
        b.id,
      )
    : form(
        "adjust",
        `<label>Why are you reducing stock?<select name="kind"><option value="walk_up">Sold in person</option><option value="waste">Discarded or damaged</option></select></label>` +
          number("qty", "How many pieces or slices?", 1, 1) +
          field(
            "reason",
            "Note for your records",
            "",
            "text",
            'required placeholder="e.g. Saturday market"',
          ),
        "Update stock",
        b.id,
      );
  return panel(
    esc(b.name),
    info,
    note(
      (planned ? "Planned" : "Baked") +
        " quantity · " +
        (b.actual ?? b.planned) +
        (+b.presold
          ? "<br>Already sold outside the website · " + b.presold
          : "") +
        "<br>Estimated sell-by time · " +
        stamp(b.sell_by),
    ) + action,
    b.id,
  );
}

function stock(batches, products, planned, now) {
  const baked = batches
    .filter((b) => b.state === "baked")
    .sort((a, b) => a.sell_by - b.sell_by);
  return (
    scheduleBatch(products) +
    (baked.length && planned.length
      ? '<a class="secondary" href="#baked-stock">Jump to baked stock ↓</a>'
      : "") +
    [
      ["pending-bakes", "To bake", planned, "No batches to bake."],
      ["baked-stock", "Already baked", baked, "No baked stock yet."],
    ]
      .map(
        ([id, title, list, empty]) => `<section class="batch-group" id="${id}">
    <h2>${title} ${pill(list.length, id === "baked-stock" ? "green" : "")}</h2>
    ${list.map((b) => batchPanel(b, now)).join("") || note(empty)}
  </section>`,
      )
      .join("")
  );
}

function bakingSchedule(planned, now) {
  const days = new Map();
  for (const batch of planned) {
    const day = dateKey(batch.bake_at);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(batch);
  }
  const firstOpen = planned.find((b) => b.bake_at >= now) ?? planned[0];
  return (
    [...days]
      .map(([day, list]) => {
        const overdue = list.filter((b) => b.bake_at < now).length;
        return `<details class="bake-day" ${list.includes(firstOpen) ? "open" : ""}>
    <summary><span>${dayLabel(day)}<small>${list.length} ${list.length === 1 ? "batch" : "batches"}${overdue ? " · " + overdue + " overdue" : ""}</small></span></summary>
    ${list.map((b) => link("batches#" + b.id, `<span>${b.planned} × ${esc(b.name)}</span><small>${b.bake_at < now ? "Overdue · " : "Ready by "}${stamp(b.bake_at, true)} · ${b.remaining} available</small>`)).join("")}
    </details>`;
      })
      .join("") || note("No upcoming bakes.")
  );
}
const statuses = {
  paid: "To pack",
  ready: "Ready for pickup",
  collected: "Picked up",
  expired: "Checkout expired",
  pending: "Awaiting payment",
  cancelled: "Cancelled",
  refunded: "Refunded",
};
function orderingControls(config) {
  const { mode, large_at } = config;
  return panel(
    "Ordering · " + mode[0].toUpperCase() + mode.slice(1),
    "Change mode or large order size",
    form(
      "settings",
      '<label>New orders<select name="mode">' +
        ["manual", "automatic", "paused"]
          .map(
            (m) =>
              `<option value="${m}" ${m === mode ? "selected" : ""}>${m[0].toUpperCase() + m.slice(1)}</option>`,
          )
          .join("") +
        "</select></label>" +
        note(
          "Manual lets you review every order. Automatic accepts small orders from baked stock only. Paused stops new requests.",
        ) +
        number(
          "large_at",
          "Large order starts at (pieces or slices)",
          large_at,
          1,
        ),
      "Save ordering settings",
    ),
  );
}
function order(o, allowRefund, slots = []) {
  let action =
    o.status === "paid"
      ? form("ready", "", "Mark ready for pickup", o.id)
      : o.status === "ready"
        ? form("collected", "", "Mark as picked up", o.id)
        : "";
  const phase = o.status === "pending" ? o.phase : null;
  const deadline = phase && ["review", "proposed"].includes(phase);
  if (deadline) {
    action = note("Approval due by " + stamp(o.deadline) + " Eastern");
    if (phase === "review" && o.deadline > new Date()) {
      action +=
        form("accept", "", "Accept & collect " + usd(o.total_cents), o.id) +
        panel(
          "Propose change",
          "Customer approval required",
          form(
            "propose",
            '<label>Pickup time<select name="slot"><option value="">Keep current pickup</option>' +
              slots
                .filter(
                  (s) =>
                    !s.closed &&
                    s.id !== o.slot &&
                    s.starts_at - Date.now() > 7200000,
                )
                .map((s) => `<option value="${s.id}">${range(s)}</option>`)
                .join("") +
              "</select></label>" +
              field(
                "details",
                "Explain the change to the customer",
                "",
                "text",
                'required maxlength="500"',
              ) +
              note(
                "Price and reserved quantities stay the same. Approval collects payment.",
              ),
            "Send proposal",
            o.id,
          ),
          "proposal-" + o.id,
        );
    }
    action += panel(
      "Decline order",
      "Release the card hold and inventory",
      form("decline", "", "Confirm decline", o.id),
      "decline-" + o.id,
    );
  }
  const state =
    {
      review: "Needs approval",
      proposed: "Waiting for customer",
      capturing: "Collecting payment",
      declining: "Releasing hold",
      expiring: "Auto-declined · releasing hold",
    }[phase] ||
    (o.intent && o.status === "expired"
      ? "Automatically declined"
      : o.intent && o.status === "cancelled"
        ? "Declined"
        : statuses[o.status]);
  if (allowRefund && ["paid", "ready", "collected"].includes(o.status))
    action += panel(
      "Record a refund",
      "",
      note(
        "Use this after a full refund in Stripe. This only updates your records.",
      ) +
        form(
          "refund",
          field("reason", "Reason for refund", "", "text", "required") +
            (o.status === "collected"
              ? ""
              : check("restock", "Return uncollected items to stock", false)),
          "Record full refund",
          o.id,
        ),
      "refund-" + o.id,
    );
  return `<article id="${o.id}">${o.arrived_at && ["paid", "ready"].includes(o.status) ? '<p class="gate">At the gate · Checked in ' + stamp(o.arrived_at) + "</p>" : ""}<div class="between">${pill(state, o.status === "ready" ? "green" : "")}<b>${usd(o.total_cents)}</b></div><h3>${esc(o.items)}</h3><b>${range(o)}</b>${note(esc(o.email) + " · #" + o.id.slice(0, 8))}${o.proposal ? note("Proposed change · " + esc(o.proposal)) : ""}${action}</article>`;
}
function todayView(orders, batches, planned, now) {
  const today = dateKey(now);
  const active = orders.filter((o) => ["paid", "ready"].includes(o.status));
  const due = active.filter((o) => dateKey(o.starts_at) === today);
  const alerts = batches.filter(
    (b) => b.state === "baked" && (+b.shortfall || (b.soon && +b.remaining)),
  );
  const stats = [
    [due.length, "Pickups", "orders"],
    [planned.length, "To bake", "batches"],
    [alerts.length, "Stock alerts", "batches#baked-stock"],
  ];
  return `<div class="stats">${stats.map(([n, title, tab]) => `<a href="/?tab=${tab}"><strong>${n}</strong>${title}</a>`).join("")}</div>
 <h2>Baking schedule</h2>${bakingSchedule(planned, now)}
 <h2>Today’s pickups</h2>${due.map((o) => order(o, false)).join("") || note("No pickups left for today.")}
 <h2>Stock alerts</h2>${alerts.map((b) => link("batches#" + b.id, esc(b.name) + "<small>" + (+b.shortfall ? "Short by " + b.shortfall : b.remaining + " left · Sell by " + stamp(b.sell_by)) + "</small>")).join("") || note("No shortages or items expiring in the next 24 hours.")}
 ${link("orders", "View all orders")}`;
}
const messages = {
  settings: "Ordering settings updated",
  accept: "Accepted. Check payment status before packing.",
  decline: "Decline requested. Releasing the card hold.",
  propose: "Change proposed. Waiting for customer approval.",
  product: "Menu item saved",
  batch: "Batch scheduled",
  adjust: "Stock updated",
  yield: "Batch marked as baked",
  limits: "Pickup limits saved",
  slot: "Pickup time added",
  refund: "Refund recorded",
  ready: "Order ready for pickup",
  collected: "Pickup recorded",
};
export function render(
  tab,
  { config, products, slots, batches, orders },
  saved,
) {
  const titles = {
    today: dayLabel(dateKey(new Date())),
    orders: "Orders",
    batches: "Batches & stock",
    menu: "Menu & prices",
    calendar: "Pickup times",
    mail: "Email previews",
  };
  if (!Object.hasOwn(titles, tab)) tab = "today";
  const now = new Date();
  const planned = batches
    .filter((b) => b.state === "confirmed")
    .sort((a, b) => a.bake_at - b.bake_at);
  const waiting = orders.filter(
    (o) => o.status === "pending" && o.phase === "review",
  ).length;
  const alerts = process.env.VAPID_PUBLIC_KEY
    ? `<order-alerts data-key="${esc(process.env.VAPID_PUBLIC_KEY)}"></order-alerts>`
    : "";
  let content = "";
  if (tab === "today")
    content =
      (waiting ? link("orders", waiting + " awaiting approval →") : "") +
      scheduleBatch(products) +
      orderingControls(config) +
      alerts +
      todayView(orders, batches, planned, now);
  if (tab === "batches") content = stock(batches, products, planned, now);
  if (tab === "menu")
    content =
      note("Choose an item to edit prices, fresh orders and availability.") +
      products.map(product).join("");
  if (tab === "calendar") content = calendar(slots);
  if (tab === "orders") {
    const current = orders.filter((o) =>
      ["paid", "ready", "pending"].includes(o.status),
    );
    content =
      orderingControls(config) +
      alerts +
      link("mail", "Preview confirmation emails") +
      "<h2>Open orders</h2>" +
      (current.map((o) => order(o, true, slots)).join("") ||
        note("No open orders.")) +
      "<h2>Order history</h2>" +
      orders
        .filter((o) => !current.includes(o))
        .map((o) => order(o, true, slots))
        .join("");
  }
  if (tab === "today" || tab === "orders") {
    const arrivals = orders.filter(
      (o) => o.arrived_at && ["paid", "ready"].includes(o.status),
    );
    content =
      `<div id="arrivals" aria-live="polite">${arrivals.map((o) => `<a class="gate" href="/?tab=orders#${o.id}">At the gate · Order #${o.id.slice(0, 8)} →</a>`).join("")}</div>` +
      content;
  }
  if (tab === "mail")
    content =
      link("orders", "Back to orders") +
      note("These sample emails stay in the kitchen. No messages are sent.") +
      orders
        .filter((o) => o.queued_at)
        .map(
          (o) =>
            `<article>To ${esc(o.email)}<h3>Your Velvet Paw pickup is confirmed</h3>${range(o)} Eastern<p>${pickupPolicy} ${address}</p><p>${esc(o.items)} · ${usd(o.total_cents)}</p>Questions? tay@velvetpawbakery.com</article>`,
        )
        .join("");
  return `<header>${brand}${form("logout", "", "Sign out")}</header>${navigation(tab === "mail" ? "orders" : tab)}<main><small class="eyebrow">${process.env.BAKERY_STRIPE_MODE === "live" ? "Live orders" : "Test orders"} · Eastern time</small><h1>${titles[tab]}</h1>${Object.hasOwn(messages, saved) ? '<p class="saved" role="status">✓ ' + messages[saved] + "</p>" : ""}${content}</main>`;
}
