import { readFileSync } from "node:fs";
import { subscription } from "../push.mjs";
import https from "node:https";
import http from "node:http";
import { isIPv4 } from "node:net";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { layout, login, render } from "./views.mjs";
import { dollarsToCents } from "./money.mjs";
// Docker publishes this listener only on the configured private interface.
// Use one explicit external origin, never untrusted forwarding headers.
const external = process.env.KITCHEN_ORIGIN
  ? new URL(process.env.KITCHEN_ORIGIN)
  : null;
const sessionCookie =
  process.env.BAKERY_STRIPE_MODE === "live" ? "__Host-vpstaffLive" : "vpstaff";
const lan = process.env.KITCHEN_LAN_IP;
if (
  lan &&
  (!isIPv4(lan) || !/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(lan))
)
  throw Error("KITCHEN_LAN_IP must be a private IPv4 address");
const pool = new pg.Pool({
  connectionString: process.env.DB_operations,
  options: "-c search_path=bakery,pg_catalog -c timezone=America/New_York",
});
const code = process.env.STAFF_CODE;
if (!code || !process.env.DB_operations)
  throw Error("Missing staff configuration");
const files = new Map(
  [
    "alerts.js",
    "sw.js",
    "apple-touch-icon.png",
    "logo.png",
    "manifest.webmanifest",
  ].map((name) => [
    "/" + name,
    readFileSync(new URL("../public/" + name, import.meta.url)),
  ]),
);
files.set("/batch.js", readFileSync(new URL("./batch.js", import.meta.url)));
const sessions = new Map();
async function dashboard(tab, saved) {
  const rows = async (sql) => (await pool.query(sql)).rows;
  const products = await rows(
    `select p.*,lower(ordering_dates)::text ord_from,(upper(ordering_dates)-1)::text ord_to,lower(pickup_dates)::text pick_from,(upper(pickup_dates)-1)::text pick_to,(select json_object_agg(portions,cents) from prices where product=p.id) prices from products p order by name`,
  );
  const slots = await rows(
    "select * from slots where ends_at>now() order by starts_at",
  );
  const batches = await rows(
    `select b.*,p.name,
    (select coalesce(sum(portions),0) from adjustments where batch=b.id and kind='presold') presold,
    b.sell_by<now()+interval '24 hours' soon from stock b join products p on p.id=b.product where b.sell_by>now() or b.shortfall>0 or b.state='confirmed' order by bake_at`,
  );
  const orders = await rows(
    `select o.*,case when exists(select from refunds r where r.order_id=o.id) then 'refunded' else o.status end status,s.starts_at,s.ends_at,c.queued_at,(select string_agg(l.portions||' × '||l.name||case when l.fresh then ' (fresh pack)' else '' end,', ') from lines l where l.order_id=o.id) items from orders o join slots s on s.id=o.slot left join confirmations c on c.order_id=o.id order by (o.status='pending' and o.phase in ('review','proposed')) desc nulls last, case when o.status='pending' then o.deadline end,s.starts_at desc,o.created_at desc`,
  );
  const [config] = await rows("select * from ordering");
  return render(tab, { config, products, slots, batches, orders }, saved);
}
async function write(f) {
  const db = await pool.connect();
  const q = (sql, ...args) => db.query(sql, args);
  try {
    await q("BEGIN");
    await q("select bakery.lock_inventory()");
    switch (f.action) {
      case "settings":
        await q("update ordering set mode=$1,large_at=$2", f.mode, f.large_at);
        break;
      case "accept":
      case "propose":
      case "decline":
        await q(
          "select bakery.staff_decision($1,$2,$3,$4)",
          f.id,
          f.action,
          f.details,
          f.slot || null,
        );
        break;
      case "refund":
        await q(
          "select bakery.record_refund($1,$2,$3)",
          f.id,
          !!f.restock,
          f.reason,
        );
        break;
      case "ready":
      case "collected":
        await q("select bakery.fulfill($1,$2)", f.id, f.action);
        break;
      case "yield":
        await q("select bakery.record_yield($1,$2,$3)", f.id, f.yield, f.bake);
        break;
      case "adjust":
        await q(
          "select bakery.adjust($1,$2,$3,$4)",
          f.id,
          f.kind,
          f.qty,
          f.reason,
        );
        break;
      case "batch":
        await q(
          "select bakery.schedule_batch($1,$2,$3,$4)",
          f.product,
          f.yield,
          f.bake,
          f.sold || 0,
        );
        break;
      case "slot":
        await q(
          "insert into slots(starts_at,ends_at,max_orders,max_batches) values($1,$2,$3,$4)",
          f.start,
          f.end,
          f.max_orders,
          f.max_batches,
        );
        break;
      case "limits":
        await q(
          "update slots set closed=$2,max_orders=$3,max_batches=$4 where id=$1",
          f.id,
          !!f.closed,
          f.max_orders,
          f.max_batches,
        );
        break;
      case "product":
        if (f.photo && !f.photo.startsWith("https://"))
          throw Error("Invalid photo");
        await q(
          `update products set enabled=$2,fresh_minimum=$3,planned_yield=$4,notice_hours=$5,ingredients=$6,allergens=$7,photo_url=$8,ordering_dates=daterange($9,$10,'[]'),pickup_dates=daterange($11,$12,'[]') where id=$1`,
          f.id,
          !!f.enabled,
          f.whole_batches ? f.yield : null,
          f.yield || null,
          f.hours,
          f.ingredients,
          f.allergens
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
          f.photo || null,
          f.ord_from || null,
          f.ord_to || null,
          f.pick_from || null,
          f.pick_to || null,
        );
        for (const k of Object.keys(f).filter((k) => /^price\d+$/.test(k)))
          await q(
            "update prices set cents=$3 where product=$1 and portions=$2",
            f.id,
            k.slice(5),
            dollarsToCents(f[k]),
          );
        break;
      default:
        throw Error("Unknown action");
    }
    await q("COMMIT");
  } catch (e) {
    await q("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
async function handleRequest(req, res) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self'; manifest-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'",
  );
  const end = (status, html) => {
    res.statusCode = status;
    res.end(layout(html));
  };
  try {
    const host = external?.host ?? req.socket.localAddress + ":8083";
    if (req.headers.host !== host) return end(403, "Private dashboard");
    const origin =
      external?.origin ??
      (req.socket.encrypted ? "https://" : "http://") + host;
    const url = new URL(req.url, origin);
    if (req.method === "GET" && files.has(url.pathname)) {
      res.setHeader(
        "Content-Type",
        url.pathname.endsWith(".js")
          ? "text/javascript"
          : url.pathname.endsWith(".png")
            ? "image/png"
            : "application/manifest+json",
      );
      return res.end(files.get(url.pathname));
    }
    const token = req.headers.cookie?.match(
      new RegExp("(?:^|; )" + sessionCookie + "=([a-f0-9]+)"),
    )?.[1];
    const signed = sessions.get(token) > Date.now();
    if (req.method === "GET" && url.pathname === "/api/arrivals") {
      if (!signed) return end(401, "Sign in first");
      const { rows } = await pool.query(
        "select id from orders o where arrived_at is not null and status in ('paid','ready') and not exists(select from refunds where order_id=o.id) order by arrived_at",
      );
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify(rows.map((o) => o.id)));
    }
    if (req.method === "POST") {
      if (req.headers.origin !== origin) return end(403, "Incorrect origin");
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 16000) return end(413, "Too large");
      }
      if (url.pathname === "/api/push") {
        if (!signed || req.headers["content-type"] !== "application/json")
          return end(403, "Sign in first");
        await pool.query(
          "select bakery.kitchen_push($1,$2)",
          subscription(JSON.parse(raw)),
        );
        res.writeHead(204);
        return res.end();
      }
      const f = Object.fromEntries(new URLSearchParams(raw));
      if (f.action === "login" && f.code === code) {
        const key = randomBytes(32).toString("hex");
        sessions.set(key, Date.now() + 8 * 3600000);
        res.setHeader(
          "Set-Cookie",
          sessionCookie +
            "=" +
            key +
            "; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800" +
            (origin.startsWith("https:") ? "; Secure" : ""),
        );
      } else if (!signed)
        return end(401, login("Check your access code and sign in again."));
      else if (f.action === "logout") sessions.delete(token);
      else {
        try {
          await write(f);
        } catch (e) {
          const hints = {
            propose:
              "Choose a pickup within the reserved items’ shelf life and available kitchen capacity, or keep the current pickup.",
            accept:
              "The review deadline may have passed or this order has changed. Refresh Orders.",
            decline: "Refresh Orders to see the latest status.",
            product:
              "Enter positive dollar amounts with up to two decimals. Check that the smallest pack fits in a batch and the end dates follow the start dates.",
            ready:
              "Record the bake first. Check for shortages and make sure the batch stays fresh through pickup.",
            batch:
              "Choose a treat and a future finish time in Tampa. Enter whole numbers. Already sold must be between zero and the total batch size.",
            yield:
              "Enter the actual quantity and a finish time that has already passed.",
            slot: "Choose an end time after pickup starts.",
          };
          return end(
            400,
            `<main class="login"><article><h1>Changes weren’t saved</h1><p>${Object.hasOwn(hints, f.action) ? hints[f.action] : "Check the current order or stock and try again."}</p><p>Use your browser’s Back button to review your entries.</p><a class="secondary" href="/">Return to kitchen</a></article></main>`,
          );
        }
        url.searchParams.set("saved", f.action);
      }

      res.writeHead(303, { Location: "/" + url.search });
      return res.end();
    }
    if (!signed) return end(200, login());
    end(
      200,
      await dashboard(
        url.searchParams.get("tab") || "today",
        url.searchParams.get("saved"),
      ),
    );
  } catch (e) {
    console.error(e.code || e.message);
    end(
      400,
      'Could not complete this action. Please try again. <a class="secondary" href="/">Back to kitchen</a>',
    );
  }
}

http
  .createServer(handleRequest)
  .listen(8083, external ? "0.0.0.0" : "127.0.0.1");
if (lan) {
  const { KITCHEN_TLS_CERT: cert, KITCHEN_TLS_KEY: key } = process.env;
  const server =
    cert || key
      ? https.createServer(
          { cert: readFileSync(cert), key: readFileSync(key) },
          handleRequest,
        )
      : http.createServer(handleRequest);
  server
    .on("error", (error) =>
      console.error("Kitchen LAN bind failed", error.code),
    )
    .listen(8083, lan, () =>
      console.log(
        `Kitchen on Wi-Fi: ${cert ? "https" : "http"}://${lan}:8083/`,
      ),
    );
}
