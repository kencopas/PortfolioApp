import { createHmac, randomBytes } from "node:crypto";
import { shop, origin } from "./database.mjs";

export const enabled = process.env.BAKERY_PROFILES === "yes";
const secret = process.env.PROFILE_SECRET;
const sid = process.env.TWILIO_VERIFY_SID;
const user = process.env.TWILIO_SID;
const password = process.env.TWILIO_CLIENT_SECRET;
export const configured = Boolean(
  shop &&
    origin &&
    secret?.length >= 32 &&
    sid?.match(/^VA[0-9a-f]{32}$/i) &&
    user &&
    password,
);
export const secure = origin?.startsWith("https://");
export const cookieName = secure ? "__Host-vp-session" : "vp-session";
export const token = () => randomBytes(32).toString("hex");
export const digest = (value) =>
  createHmac("sha256", secret).update(value).digest("hex");

export function normalize(channel, value) {
  if (typeof value !== "string" || value.length > 254) return null;
  if (channel === "email") {
    const email = value.trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  }
  if (channel !== "sms") return null;
  const phone = value.replace(/[().\s-]/g, "");
  return /^(?:\+?1)?[2-9]\d{2}[2-9]\d{6}$/.test(phone)
    ? "+1" + phone.slice(-10)
    : null;
}

export async function current(jar) {
  const value = jar.get(cookieName)?.value;
  if (!enabled || !configured || !value) return null;
  return (
    (
      await shop.query(
        `SELECT c.id,c.name,c.phone,c.email,bakery.welcome_status(c.id) AS welcome,
 s.created > now()-interval '10 minutes' AS recent
 FROM bakery.customer_sessions s JOIN bakery.customers c ON c.id=s.customer
 WHERE s.digest=$1 AND s.expires>now()`,
        [digest(value)],
      )
    ).rows[0] || null
  );
}

export async function limit(key, max, seconds) {
  const result = await shop.query(
    `INSERT INTO bakery.verification_limits AS v VALUES($1,1,now()+$2*interval '1 second')
 ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN v.expires<=now() THEN 1 ELSE v.hits+1 END,
 expires=CASE WHEN v.expires<=now() THEN excluded.expires ELSE v.expires END
 WHERE v.expires<=now() OR v.hits<$3 RETURNING hits`,
    [digest(key), seconds, max],
  );
  return result.rowCount === 1;
}

export async function verify(to, channel, code) {
  const response = await fetch(
    "https://verify.twilio.com/v2/Services/" +
      sid +
      (code ? "/VerificationCheck" : "/Verifications"),
    {
      method: "POST",
      headers: {
        Authorization:
          "Basic " + Buffer.from(user + ":" + password).toString("base64"),
      },
      body: new URLSearchParams(
        code ? { To: to, Code: code } : { To: to, Channel: channel },
      ),
      signal: AbortSignal.timeout(8000),
      redirect: "error",
      cache: "no-store",
    },
  );
  if (!response.ok) return false;
  const result = await response.json();
  return (
    result.to === to &&
    result.channel === channel &&
    result.status === (code ? "approved" : "pending")
  );
}

export async function signIn(account, channel, to) {
  const db = await shop.connect();
  const session = token();
  try {
    await db.query("BEGIN");
    const column = channel === "sms" ? "phone" : "email";
    const args = channel === "sms" ? [to, digest("phone:" + to)] : [to];
    const fields = channel === "sms" ? "phone,phone_key" : "email";
    const params = channel === "sms" ? "$1,$2" : "$1";
    let id = account?.id;
    if (id) {
      const result = await db.query(
        `UPDATE bakery.customers SET (${fields})=ROW(${params}) WHERE id=$${args.length + 1} RETURNING id`,
        [...args, id],
      );
      if (!result.rowCount) throw Error();
      await db.query("DELETE FROM bakery.customer_sessions WHERE customer=$1", [
        id,
      ]);
    } else {
      id = (
        await db.query(
          `INSERT INTO bakery.customers (${fields}) VALUES (${params}) ON CONFLICT (${column}) DO UPDATE SET ${column}=excluded.${column} RETURNING id`,
          args,
        )
      ).rows[0].id;
    }
    await db.query("DELETE FROM bakery.customer_sessions WHERE expires<=now()");
    await db.query(
      "INSERT INTO bakery.customer_sessions(digest,customer) VALUES($1,$2)",
      [digest(session), id],
    );
    await db.query("COMMIT");
    return session;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
