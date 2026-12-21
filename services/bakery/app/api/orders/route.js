import { origin, payments } from "../../database.mjs";
import { validId } from "../../orderHistory.mjs";

export async function POST(request) {
  if (
    !origin ||
    request.headers.get("origin") !== origin ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  const ids = await request.json().catch(() => null);
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 50 ||
    !ids.every(validId)
  )
    return new Response(null, { status: 400 });
  if (!payments) return new Response(null, { status: 503 });
  // Possession of each private confirmation ID is required. Abandoned
  // checkouts and their temporary holds are not submitted orders.
  const { rows } = await payments.query(
    `
    SELECT o.id, o.total_cents, o.phase, s.starts_at, s.ends_at,
      CASE WHEN EXISTS (SELECT FROM bakery.refunds r WHERE r.order_id=o.id)
        THEN 'refunded' ELSE o.status END AS status,
      (SELECT json_agg(json_build_object('name',l.name,'portions',l.portions) ORDER BY l.name)
        FROM bakery.lines l WHERE l.order_id=o.id) AS lines
    FROM bakery.orders o JOIN bakery.slots s ON o.slot=s.id
    WHERE o.id=ANY($1::uuid[]) AND (o.intent IS NOT NULL OR o.status IN ('paid','ready','collected'))
  `,
    [ids],
  );
  return Response.json(rows, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
