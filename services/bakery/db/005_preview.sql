SET search_path = bakery, pg_catalog;
CREATE TABLE confirmations (
  order_id uuid PRIMARY KEY REFERENCES orders,
  queued_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE FUNCTION queue_confirmation() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
BEGIN
  INSERT INTO confirmations(order_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER paid_confirmation AFTER UPDATE OF status ON orders
FOR EACH ROW WHEN (NEW.status='paid' AND OLD.status='pending')
EXECUTE FUNCTION queue_confirmation();

CREATE ROLE bakery_payments NOLOGIN;
GRANT USAGE ON SCHEMA bakery TO bakery_payments;
GRANT SELECT(id,slot,status,total_cents,checkout_session,review_at,created_at),UPDATE(checkout_session) ON orders TO bakery_payments;
GRANT SELECT ON lines,slots TO bakery_payments;
GRANT EXECUTE ON FUNCTION resolve(uuid,text),lock_inventory() TO bakery_payments;
GRANT SELECT ON confirmations TO bakery_operations;
GRANT UPDATE ON products,prices,slots TO bakery_operations;
GRANT INSERT ON slots,batches TO bakery_operations;
REVOKE EXECUTE ON FUNCTION queue_confirmation() FROM PUBLIC;
