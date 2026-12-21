SET search_path = bakery, pg_catalog;
CREATE FUNCTION record_yield(batch_id uuid, yield_count integer, baked timestamptz, expires timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
BEGIN
  PERFORM lock_inventory();
  IF baked > clock_timestamp() THEN RAISE EXCEPTION 'future bake'; END IF;
  UPDATE batches SET state='baked', actual=yield_count, bake_at=baked, sell_by=expires
    WHERE id=batch_id AND state='confirmed';
  IF NOT FOUND THEN RAISE EXCEPTION 'expected confirmed batch'; END IF;
END $$;

CREATE FUNCTION adjust(batch_id uuid, kind text, qty integer, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
BEGIN
  PERFORM lock_inventory();
  IF NOT EXISTS (SELECT FROM stock WHERE id=batch_id AND state='baked'
    AND (kind='waste' OR (remaining>=qty AND sell_by>clock_timestamp()))) THEN
    RAISE EXCEPTION 'stock unavailable';
  END IF;
  INSERT INTO adjustments(batch,kind,portions,reason) VALUES(batch_id,kind,qty,reason);
END $$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA bakery FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_yield(uuid,integer,timestamptz,timestamptz),
  adjust(uuid,text,integer,text) TO bakery_operations;

-- No customer details or internal batch identifiers in the public availability feed.
CREATE VIEW availability AS
WITH capacity AS (
  SELECT s.*,
    greatest(0,s.max_batches - (SELECT count(*) FROM batches b
      WHERE b.slot=s.id AND b.state<>'cancelled')) AS open_batches
  FROM slots s
  WHERE NOT s.closed AND s.starts_at>statement_timestamp()
    AND s.max_orders>(SELECT count(*) FROM orders o WHERE o.slot=s.id
      AND o.status NOT IN ('expired','cancelled'))
)
SELECT s.id AS slot, p.id AS product,
  coalesce(sum(b.remaining) FILTER (WHERE b.state='baked'),0) AS ready,
  coalesce(sum(b.remaining) FILTER (WHERE b.state='confirmed'),0) AS upcoming,
  CASE WHEN s.open_batches>0 AND s.starts_at>=statement_timestamp()+make_interval(hours=>p.notice_hours)
    THEN p.fresh_minimum END AS minimum_to_bake
FROM capacity s CROSS JOIN products p
LEFT JOIN stock b ON b.product=p.id AND b.bake_at<=s.starts_at AND b.sell_by>=s.ends_at
WHERE p.enabled AND p.ordering_dates @> (statement_timestamp() AT TIME ZONE 'America/New_York')::date
  AND p.pickup_dates @> (s.starts_at AT TIME ZONE 'America/New_York')::date
GROUP BY s.id,p.id,s.open_batches,s.starts_at;
GRANT SELECT ON availability TO bakery_storefront,bakery_operations;
