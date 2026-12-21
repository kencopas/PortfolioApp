SET search_path=bakery,pg_catalog;
ALTER TABLE orders ADD COLUMN arrived_at timestamptz;
GRANT SELECT(arrived_at) ON orders TO bakery_payments;
ALTER TABLE subscriptions ADD COLUMN reminder_sent boolean NOT NULL DEFAULT false,
 ADD COLUMN pickup_sent boolean NOT NULL DEFAULT false;
ALTER TABLE deliveries ADD COLUMN expires_at timestamptz;

-- Only the private order link can check in. Repeat taps are harmless,
-- including a retry after the original response was lost.
CREATE FUNCTION check_in(purchase uuid) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE arrival timestamptz; cutoff timestamptz;
BEGIN
 PERFORM lock_inventory();
 SELECT o.arrived_at,s.ends_at INTO STRICT arrival,cutoff FROM orders o JOIN slots s ON s.id=o.slot
 WHERE o.id=purchase AND o.status IN ('paid','ready')
 AND clock_timestamp()>=s.starts_at-interval '30 minutes' AND clock_timestamp()<s.ends_at
 AND NOT EXISTS(SELECT FROM refunds WHERE order_id=o.id) FOR UPDATE OF o;
 IF arrival IS NULL THEN
   UPDATE orders SET arrived_at=clock_timestamp() WHERE id=purchase RETURNING arrived_at INTO arrival;
   INSERT INTO deliveries(device,purchase,event,expires_at)
    SELECT id,check_in.purchase,'arrived',cutoff FROM subscriptions WHERE order_id IS NULL;
   DELETE FROM deliveries WHERE deliveries.purchase=check_in.purchase AND event IN ('reminder','pickup');
 END IF;
 RETURN arrival;
END $$;

-- Claim each reminder per device in the same transaction that queues it.
-- Late subscribers receive only the action that is still relevant.
CREATE FUNCTION queue_pickups() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 PERFORM lock_inventory();
 DELETE FROM deliveries d USING orders o WHERE d.purchase=o.id AND d.expires_at IS NOT NULL
 AND (d.expires_at<=now() OR o.status NOT IN ('paid','ready') OR EXISTS(SELECT FROM refunds WHERE order_id=o.id));
 WITH due AS (
  UPDATE subscriptions sub SET reminder_sent=true,pickup_sent=now()>=s.starts_at
  FROM orders o JOIN slots s ON o.slot=s.id
  WHERE sub.order_id=o.id AND o.status IN ('paid','ready') AND o.arrived_at IS NULL
  AND NOT EXISTS(SELECT FROM refunds WHERE order_id=o.id)
  AND now()>=s.starts_at-interval '30 minutes' AND now()<s.ends_at
  AND CASE WHEN now()<s.starts_at THEN NOT sub.reminder_sent ELSE NOT sub.pickup_sent END
  RETURNING sub.id,sub.order_id,sub.pickup_sent,s.starts_at,s.ends_at
 )
 INSERT INTO deliveries(device,purchase,event,expires_at)
 SELECT id,order_id,CASE WHEN pickup_sent THEN 'pickup' ELSE 'reminder' END,
 CASE WHEN pickup_sent THEN ends_at ELSE starts_at END FROM due;
END $$;
REVOKE EXECUTE ON FUNCTION check_in(uuid),queue_pickups() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION check_in(uuid),queue_pickups() TO bakery_payments;
