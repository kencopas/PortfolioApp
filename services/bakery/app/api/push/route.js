import { origin, order, payments } from "../../database.mjs";
import { subscription } from "../../../push.mjs";
export async function POST(req) {
  if (
    !origin ||
    req.headers.get("origin") !== origin ||
    req.headers.get("content-type") !== "application/json"
  )
    return new Response(null, { status: 403 });
  try {
    const data = await req.json();
    const saved = await order(data.id);
    if (!saved || (!saved.intent && saved.status === "pending")) throw Error();
    await payments.query("select bakery.subscribe($1,$2,$3)", [
      saved.id,
      ...subscription(data),
    ]);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
