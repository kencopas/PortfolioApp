SET search_path = bakery, pg_catalog;
UPDATE products SET enabled=true, fresh_minimum=6, planned_yield=12 WHERE id='brown-butter';
INSERT INTO slots(id,starts_at,ends_at,max_orders,max_batches) VALUES
('00000000-0000-0000-0000-000000000001',now()+interval '72 hours',now()+interval '73 hours',10,1),
('00000000-0000-0000-0000-000000000002',now()+interval '24 hours',now()+interval '25 hours',1,1);
DO $$
DECLARE
  pickup uuid := '00000000-0000-0000-0000-000000000001';
  early uuid := '00000000-0000-0000-0000-000000000002';
  pack jsonb := '{"brown-butter":{"portions":6,"fresh":true}}';
  four jsonb := '{"brown-butter":{"portions":4,"fresh":false}}';
  first_id uuid;
  second_id uuid;
  batch_id uuid;
BEGIN
  ASSERT (SELECT count(*)=15 FROM products);
  ASSERT (SELECT count(*)=57 FROM prices);
  ASSERT best_price('brown-butter',5)=1550;
  ASSERT best_price('brown-butter',6)=1600;
  ASSERT best_price('banana',9)=2100;
  ASSERT NOT has_table_privilege('bakery_storefront','bakery.orders','SELECT');
  ASSERT NOT has_function_privilege('bakery_storefront','bakery.resolve(uuid,text)','EXECUTE');
  BEGIN
    PERFORM quote(early,pack);
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='fresh pack unavailable'; END;
  UPDATE products SET pickup_dates='empty' WHERE id='brown-butter';
  BEGIN
    PERFORM quote(pickup,pack);
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='product unavailable'; END;
  UPDATE products SET pickup_dates='(,)' WHERE id='brown-butter';
  BEGIN
    PERFORM reserve(pickup,pack,'test@example.com',1);
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='price changed'; END;
  ASSERT NOT EXISTS (SELECT FROM orders);
  first_id := reserve(pickup,pack,'test@example.com',1600);
  ASSERT NOT EXISTS (SELECT FROM stock);
  BEGIN
    PERFORM quote(pickup,pack);
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='production full'; END;
  PERFORM resolve(first_id,'expired');
  first_id := reserve(pickup,pack,'test@example.com',1600);
  PERFORM resolve(first_id,'paid');
  PERFORM resolve(first_id,'paid');
  ASSERT (SELECT upcoming=6 AND minimum_to_bake IS NULL FROM availability WHERE slot=pickup);
  BEGIN
    PERFORM resolve(first_id,'ready');
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='production incomplete'; END;
  SELECT id INTO STRICT batch_id FROM stock WHERE remaining=6;
  second_id := reserve(pickup,four,'test@example.com',1225);
  ASSERT (SELECT remaining=2 FROM stock WHERE id=batch_id);
  PERFORM resolve(second_id,'cancelled');
  ASSERT (SELECT remaining=6 FROM stock WHERE id=batch_id);
  second_id := reserve(pickup,four,'test@example.com',1225);
  PERFORM resolve(second_id,'paid');
  PERFORM record_yield(batch_id,11,now(),now()+interval '74 hours');
  ASSERT (SELECT remaining=1 FROM stock WHERE id=batch_id);
  PERFORM adjust(batch_id,'waste',2,'damaged');
  ASSERT (SELECT remaining=0 AND shortfall=1 FROM stock WHERE id=batch_id);
  UPDATE prices SET cents=1700 WHERE product='brown-butter' AND portions=6;
  ASSERT (SELECT cents=1600 FROM lines WHERE order_id=first_id);
  BEGIN
    PERFORM resolve(first_id,'expired');
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='invalid order transition'; END;
END $$;

-- Earlier expiry is used first, even when the basket spans batches.
INSERT INTO batches(product,slot,state,planned,actual,bake_at,sell_by)
SELECT 'brown-butter',id,'baked',n,n,now(),now()+make_interval(hours=>hours)
FROM slots CROSS JOIN (VALUES (10,24),(2,26),(3,27)) t(n,hours)
WHERE max_orders=1;
UPDATE ordering SET mode='automatic';
SET ROLE bakery_storefront;
DO $$
BEGIN
  ASSERT (SELECT ready=5 AND minimum_to_bake IS NULL FROM availability
          WHERE slot='00000000-0000-0000-0000-000000000002');
END $$;
SELECT request_order('00000000-0000-0000-0000-000000000002',
  '{"brown-butter":{"portions":4,"fresh":false}}','test@example.com',1225) AS held \gset
RESET ROLE;
DO $$
BEGIN
  ASSERT (SELECT remaining=0 FROM stock WHERE planned=2);
  ASSERT (SELECT remaining=1 FROM stock WHERE planned=3);
  ASSERT (SELECT remaining=10 FROM stock WHERE planned=10);
  BEGIN
    PERFORM quote('00000000-0000-0000-0000-000000000002',
      '{"brown-butter":{"portions":1,"fresh":false}}');
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='pickup unavailable'; END;
END $$;
UPDATE slots SET max_orders=5 WHERE max_orders=1;
