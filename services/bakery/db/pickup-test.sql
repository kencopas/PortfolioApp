BEGIN;
SET search_path=bakery,pg_catalog;
DO $$
DECLARE window_id uuid; purchase_id uuid; arrival timestamptz;
BEGIN
 INSERT INTO slots(starts_at,ends_at,max_orders,max_batches)
 VALUES(now()+interval '40 minutes',now()+interval '2 hours',5,1) RETURNING id INTO window_id;
 INSERT INTO orders(slot,email,total_cents) VALUES(window_id,'example@example.com',325) RETURNING id INTO purchase_id;
 PERFORM kitchen_push('staff','{}');
 PERFORM subscribe(purchase_id,'customer','{}');
 PERFORM queue_pickups();
 ASSERT NOT EXISTS(SELECT FROM deliveries WHERE purchase=purchase_id);
 PERFORM resolve(purchase_id,'paid');
 BEGIN
   PERFORM check_in(purchase_id);
   ASSERT false;
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM queue_pickups();
 ASSERT NOT EXISTS(SELECT FROM deliveries WHERE event='reminder' AND purchase=purchase_id);
 UPDATE slots SET starts_at=now()+interval '25 minutes' WHERE id=window_id;
 PERFORM queue_pickups();
 PERFORM queue_pickups();
 ASSERT (SELECT count(*)=1 FROM deliveries WHERE event='reminder' AND purchase=purchase_id);
 UPDATE slots SET starts_at=now()-interval '1 minute' WHERE id=window_id;
 PERFORM queue_pickups();
 PERFORM queue_pickups();
 ASSERT (SELECT count(*)=1 FROM deliveries WHERE event='pickup' AND purchase=purchase_id);
 arrival:=check_in(purchase_id);
 ASSERT check_in(purchase_id)=arrival;
 PERFORM queue_pickups();
 ASSERT NOT EXISTS(SELECT FROM deliveries WHERE event IN ('reminder','pickup') AND purchase=purchase_id);
 ASSERT (SELECT count(*)=1 FROM deliveries WHERE event='arrived' AND purchase=purchase_id);
 PERFORM record_refund(purchase_id,true,'test');
 PERFORM queue_pickups();
 ASSERT NOT EXISTS(SELECT FROM deliveries WHERE event='arrived' AND purchase=purchase_id);
 BEGIN
   PERFORM check_in(purchase_id);
   ASSERT false;
 EXCEPTION WHEN no_data_found THEN NULL; END;
END $$;
ROLLBACK;
