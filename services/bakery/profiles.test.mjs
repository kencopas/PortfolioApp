import assert from "node:assert/strict";
import test from "node:test";
import { normalize, verify } from "./app/profiles.mjs";
import { reorder } from "./app/availability.mjs";

test("SMS uses one canonical identity and email is case insensitive", () => {
  for (const value of ["(813) 555-0123", "+1 813 555 0123", "18135550123"])
    assert.equal(normalize("sms", value), "+18135550123");
  for (const value of [
    null,
    123,
    "555-0123",
    "++18135550123",
    "name@example.com",
  ])
    assert.equal(normalize("sms", value), null);
  assert.equal(
    normalize("email", " Person@Example.com "),
    "person@example.com",
  );
  assert.equal(normalize("email", "one@two@example.com"), null);
  assert.equal(normalize("voice", "+18135550123"), null);
});
test("Verify rejects a pending response, wrong channel or different address", async (t) => {
  const to = "a@example.org";
  const result = { to, channel: "email", status: "pending" };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.method, "POST");
    assert.equal(options.body.get("To"), to);
    return Response.json(result);
  });
  assert.equal(await verify(to, "email"), true);
  assert.equal(await verify(to, "email", "123456"), false);
  result.status = "approved";
  assert.equal(await verify(to, "email", "123456"), true);
  result.channel = "sms";
  assert.equal(await verify(to, "email", "123456"), false);
  result.channel = "email";
  result.to = "other@example.org";
  assert.equal(await verify(to, "email", "123456"), false);
});
test("order again selects a current pickup and skips unavailable products", () => {
  const tomorrow = new Date(Date.now() + 86400000).toISOString();
  const items = [
    {
      id: "cookie",
      prices: { 1: 300 },
      windows: [{ slot: "new", start: tomorrow, ready: 2, upcoming: 0 }],
    },
  ];
  const lines = [
    { product: "cookie", portions: 2, fresh: false, name: "Cookie" },
    { product: "gone", portions: 1, fresh: false, name: "Pie" },
  ];
  assert.deepEqual(reorder(items, lines, { mode: "manual" }), {
    slot: "new",
    basket: { cookie: { portions: 2, fresh: false } },
    skipped: ["Pie"],
  });
  assert.equal(reorder([], lines, {}), null);
});
