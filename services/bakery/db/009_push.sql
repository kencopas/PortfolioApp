SET search_path=bakery,pg_catalog;
CREATE TABLE subscriptions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 order_id uuid REFERENCES orders, -- null for kitchen devices
 endpoint text NOT NULL,
 keys jsonb NOT NULL,
 UNIQUE NULLS NOT DISTINCT(order_id,endpoint)
);
CREATE TABLE deliveries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 device bigint REFERENCES subscriptions ON DELETE CASCADE,
 purchase uuid NOT NULL REFERENCES orders,
 event text NOT NULL,
 attempts integer NOT NULL DEFAULT 0,
 retry_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT,DELETE ON subscriptions,deliveries TO bakery_payments;
GRANT UPDATE(attempts,retry_at) ON deliveries TO bakery_payments;
CREATE FUNCTION subscribe(purchase uuid,address text,credentials jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 IF credentials IS NULL THEN
   DELETE FROM subscriptions WHERE order_id IS NOT DISTINCT FROM purchase AND endpoint=address;
 ELSE
   INSERT INTO subscriptions(order_id,endpoint,keys) VALUES(purchase,address,credentials)
   ON CONFLICT(order_id,endpoint) DO UPDATE SET keys=excluded.keys;
 END IF;
END $$;
CREATE FUNCTION kitchen_push(address text,credentials jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
 SELECT subscribe(null,address,credentials)
$$;
CREATE FUNCTION queue_notification() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE purchase uuid; event_name text;
BEGIN
 IF TG_TABLE_NAME='refunds' THEN
   purchase:=NEW.order_id;
   event_name:='refunded';
 ELSE
   purchase:=NEW.id;
   IF NEW.intent IS NOT NULL AND OLD.intent IS NULL AND NEW.phase IN ('review','capturing') THEN
     INSERT INTO deliveries(device,purchase,event)
      SELECT id,purchase,CASE WHEN NEW.phase='review' THEN 'new' ELSE 'automatic' END FROM subscriptions WHERE order_id IS NULL;
   END IF;
   IF NEW.status='expired' AND OLD.phase='expiring' THEN RETURN NEW; END IF;
   IF NEW.status<>OLD.status THEN
     event_name:=CASE WHEN NEW.status='cancelled' AND NEW.intent IS NOT NULL THEN 'declined' ELSE NEW.status END;
   ELSIF NEW.phase IS DISTINCT FROM OLD.phase AND NEW.phase IN ('review','proposed','expiring') THEN
     event_name:=NEW.phase;
   ELSE RETURN NEW; END IF;
 END IF;
 INSERT INTO deliveries(device,purchase,event) SELECT id,purchase,event_name FROM subscriptions WHERE order_id=purchase;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_order AFTER UPDATE OF phase,status ON orders FOR EACH ROW EXECUTE FUNCTION queue_notification();
CREATE TRIGGER notify_refund AFTER INSERT ON refunds FOR EACH ROW EXECUTE FUNCTION queue_notification();
REVOKE EXECUTE ON FUNCTION subscribe(uuid,text,jsonb),kitchen_push(text,jsonb),queue_notification() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION subscribe(uuid,text,jsonb) TO bakery_payments;
GRANT EXECUTE ON FUNCTION kitchen_push(text,jsonb) TO bakery_operations;
