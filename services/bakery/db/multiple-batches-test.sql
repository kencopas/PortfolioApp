BEGIN;
SET search_path=bakery,pg_catalog;
DO $$
DECLARE s uuid; purchase uuid;
BEGIN
 UPDATE products SET enabled=true, fresh_minimum=6, planned_yield=12 WHERE id='fudge';
 INSERT INTO slots(starts_at,ends_at,max_orders,max_batches)
 VALUES(now()+interval '120 hours',now()+interval '121 hours',10,3) RETURNING id INTO s;
 BEGIN
   PERFORM quote(s,'{"fudge":{"portions":15,"fresh":true}}');
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='fresh pack unavailable'; END;
 BEGIN
   PERFORM request_order(s,'{"fudge":{"portions":6,"fresh":true}}','test@example.com',2000);
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='whole batches only'; END;
 BEGIN
   PERFORM request_card_order(s,'{"fudge":{"portions":12,"fresh":true}}','test@example.com',3600,1);
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='discounted total changed'; END;
 BEGIN
   PERFORM request_card_order(s,'{"fudge":{"portions":12,"fresh":true}}','test@example.com',100,90);
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='price changed'; END;
 ASSERT (SELECT open_batches=3 FROM availability WHERE slot=s AND product='fudge');
 purchase:=request_card_order(s,'{"fudge":{"portions":12,"fresh":true}}','test@example.com',3600,3240);
 ASSERT (SELECT total_cents=3240 AND card_discount_cents=360 FROM orders WHERE id=purchase);
 ASSERT (SELECT sum(cents)=3600 FROM lines WHERE order_id=purchase);
 PERFORM resolve(purchase,'cancelled');
 purchase:=request_order(s,'{"fudge":{"portions":36,"fresh":true}}','test@example.com',10800);
 ASSERT (SELECT count(*)=3 AND sum(portions)=36 AND max(portions)=12 FROM allocations WHERE order_id=purchase);
 ASSERT (SELECT open_batches=0 FROM availability WHERE slot=s AND product='fudge');
 BEGIN
   PERFORM quote(s,'{"fudge":{"portions":6,"fresh":true}}');
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='production full'; END;
 PERFORM resolve(purchase,'cancelled');
 ASSERT (SELECT open_batches=3 FROM availability WHERE slot=s AND product='fudge');
 purchase:=request_order(s,'{"fudge":{"portions":24,"fresh":true}}','test@example.com',7200);
 PERFORM resolve(purchase,'paid');
 ASSERT (SELECT count(*)=2 AND bool_and(state='confirmed') FROM batches WHERE started_by=purchase);
 UPDATE slots SET max_batches=12 WHERE id=s;
 BEGIN
   PERFORM request_order(s,'{"fudge":{"portions":48,"fresh":true},"brown-butter":{"portions":36,"fresh":true}}','test@example.com',23400);
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='batch limit'; END;
 ASSERT (SELECT open_batches=10 FROM availability WHERE slot=s AND product='fudge');
 purchase:=request_order(s,'{"fudge":{"portions":48,"fresh":true},"brown-butter":{"portions":24,"fresh":true}}','test@example.com',20400);
 ASSERT (SELECT count(*)=6 FROM batches WHERE started_by=purchase);
END $$;
ROLLBACK;
