SET search_path = bakery, pg_catalog;
-- Staff record a completed full refund. Keep paid allocations for audit.
CREATE TABLE refunds (
 order_id uuid PRIMARY KEY REFERENCES orders,
 restock boolean NOT NULL,
 reason text NOT NULL CHECK (btrim(reason)<>''),
 recorded_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON refunds TO bakery_operations,bakery_payments;

CREATE FUNCTION record_refund(purchase uuid, put_back boolean, note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 PERFORM lock_inventory();
 IF NOT EXISTS (SELECT FROM orders WHERE id=purchase AND
    (status IN ('paid','ready') OR (status='collected' AND NOT put_back))) THEN
   RAISE EXCEPTION 'ineligible refund';
 END IF;
 INSERT INTO refunds VALUES (purchase,put_back,note,now());
END $$;
REVOKE ALL ON FUNCTION record_refund(uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_refund(uuid,boolean,text) TO bakery_operations;

CREATE FUNCTION protect_refund() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM refunds WHERE order_id=NEW.id) THEN
   RAISE EXCEPTION 'already refunded';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION protect_refund() FROM PUBLIC;
CREATE TRIGGER block_refunded BEFORE UPDATE OF status ON orders
FOR EACH ROW EXECUTE FUNCTION protect_refund();

CREATE OR REPLACE VIEW stock AS
SELECT b.*, greatest(balance, 0) AS remaining, greatest(-balance, 0) AS shortfall
FROM batches b
CROSS JOIN LATERAL (
  SELECT coalesce(b.actual,b.planned)
    - coalesce((SELECT sum(a.portions) FROM allocations a JOIN orders o ON o.id=a.order_id
                WHERE a.batch=b.id AND NOT EXISTS (SELECT FROM refunds r WHERE r.order_id=o.id AND r.restock) AND o.status NOT IN ('expired','cancelled')),0)
    - coalesce((SELECT sum(portions) FROM adjustments WHERE batch=b.id),0) AS balance
) counts
WHERE b.state IN ('confirmed','baked');
