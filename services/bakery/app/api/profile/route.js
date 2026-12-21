import { cookies } from "next/headers";
import { shop, origin } from "../../database.mjs";
import { validId } from "../../orderHistory.mjs";
import {
  enabled,
  configured,
  current,
  cookieName,
  secure,
  normalize,
  limit,
  verify,
  signIn,
  digest,
} from "../../profiles.mjs";

const reply = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (error, status = 400) => reply({ error }, status);
export async function POST(req) {
  if (!enabled || !configured)
    return fail("Sign-in is unavailable. Guest checkout is still open.", 503);
  if (
    req.headers.get("origin") !== origin ||
    req.headers.get("content-type") !== "application/json"
  )
    return fail("Invalid request.", 403);
  const data = await req.json().catch(() => null);
  if (!data) return fail("Invalid request.");
  const { action, channel, code } = data;
  const jar = await cookies();
  const options = { httpOnly: true, secure, sameSite: "lax", path: "/" };
  const challenge = cookieName + "-challenge";
  try {
    const account = await current(jar);
    if (action === "send" || action === "check") {
      if (account && !account.recent)
        return fail(
          "Sign out and sign back in before changing your contact details.",
        );
      const to = normalize(channel, data.contact);
      if (!to)
        return fail(
          channel === "sms"
            ? "Enter a valid US phone number."
            : "Enter a valid email address.",
        );
      const binding = digest(JSON.stringify([account?.id, channel, to]));
      const slow = () =>
        fail("Too many attempts. Please wait before trying again.", 429);
      if (action === "send") {
        if (
          !(await limit("pause:" + to, 1, 60)) ||
          !(await limit("send:" + to, 4, 3600)) ||
          !(await limit("all sends", 60, 3600)) ||
          !(await limit("daily sends", 150, 86400))
        )
          return slow();
        await shop.query(
          "DELETE FROM bakery.verification_limits WHERE expires<=now()",
        );
        if (!(await verify(to, channel)))
          return fail(
            "Couldn’t send a code. Check your details and try again later.",
            503,
          );
        jar.set(challenge, binding, { ...options, maxAge: 600 });
        return reply({ sent: true });
      }
      if (
        typeof code !== "string" ||
        !/^\d{6}$/.test(code) ||
        jar.get(challenge)?.value !== binding
      )
        return fail("Request a new code and enter all six digits.");
      if (!(await limit("check:" + to, 5, 600))) return slow();
      if (!(await verify(to, channel, code)))
        return fail("That code is incorrect or expired.");
      jar.set(challenge, "", { ...options, maxAge: 0 });
      const session = await signIn(account, channel, to);
      jar.set(cookieName, session, { ...options, maxAge: 2592000 });
      return reply({ ok: true });
    }
    if (action === "logout" || action === "delete") {
      const linked = account
        ? (
            await shop.query(
              "SELECT purchase FROM bakery.customer_orders WHERE customer=$1",
              [account.id],
            )
          ).rows.map((row) => row.purchase)
        : [];
      if (account && action === "delete") {
        if (!account.recent)
          return fail(
            "Sign out and sign back in before deleting your profile.",
          );
        await shop.query("DELETE FROM bakery.customers WHERE id=$1", [
          account.id,
        ]);
      } else if (account)
        await shop.query(
          "DELETE FROM bakery.customer_sessions WHERE digest=$1",
          [digest(jar.get(cookieName).value)],
        );
      jar.set(cookieName, "", { ...options, maxAge: 0 });
      jar.set(challenge, "", { ...options, maxAge: 0 });
      return reply({ ok: true, linked });
    }
    if (!account) return fail("Sign in again.", 401);
    if (
      action === "save" &&
      typeof data.name === "string" &&
      data.name.trim() &&
      data.name.length <= 80
    ) {
      await shop.query("UPDATE bakery.customers SET name=$1 WHERE id=$2", [
        data.name.trim(),
        account.id,
      ]);
      return reply({ ok: true });
    }
    if (
      action === "claim" &&
      account.email &&
      Array.isArray(data.ids) &&
      data.ids.length <= 100 &&
      data.ids.every(validId)
    ) {
      await shop.query("SELECT bakery.claim_receipts($1,$2)", [
        account.id,
        data.ids,
      ]);
      return reply({ ok: true });
    }
    return fail("Check your details.");
  } catch (e) {
    return e.code === "23505"
      ? fail(
          "That contact belongs to another profile. Sign in with it separately.",
          409,
        )
      : fail("Couldn’t complete that request. Please try again later.", 503);
  }
}
