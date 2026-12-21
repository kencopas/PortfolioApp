BEGIN;
SET search_path=bakery,pg_catalog;
DO $$
DECLARE s uuid; later uuid; p uuid;
 basket jsonb:='{"brown-butter":{"portions":12,"fresh":true}}';
BEGIN
 INSERT INTO slots(starts_at,ends_at,max_orders,max_batches) VALUES(now()+interval '60 hours',now()+interval '61 hours',3,3) RETURNING id INTO s;
 INSERT INTO slots(starts_at,ends_at,max_orders,max_batches) VALUES(now()+interval '90 hours',now()+interval '91 hours',3,3) RETURNING id INTO later;
 PERFORM kitchen_push('staff','{}');
 UPDATE ordering SET mode='paused';
 BEGIN
  PERFORM request_order(s,basket,'test@example.com',3000);
  ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='ordering paused'; END;
 UPDATE ordering SET mode='manual';
 p:=request_order(s,basket,'test@example.com',3000);
 PERFORM authorize_order(p,'pi_local');
 PERFORM subscribe(p,'customer','{}');
 ASSERT (SELECT phase='review' AND deadline=now()+interval '36 hours' FROM orders WHERE id=p);
 PERFORM staff_decision(p,'propose','Later pickup',later);
 ASSERT (SELECT slot=later AND phase='proposed' FROM orders WHERE id=p);
 BEGIN
   PERFORM staff_decision(p,'accept',null,null);
   ASSERT false;
 EXCEPTION WHEN no_data_found THEN NULL; END;
 PERFORM customer_decision(p,true);
 ASSERT (SELECT phase='capturing' AND status='pending' FROM orders WHERE id=p);
 PERFORM resolve(p,'paid');
 ASSERT (SELECT count(*)=3 FROM deliveries WHERE purchase=p);
 UPDATE ordering SET mode='automatic';
 p:=request_order(later,basket,'test@example.com',3000);
 PERFORM authorize_order(p,'pi_expire');
 ASSERT (SELECT phase='review' AND deadline BETWEEN now()+interval '48 hours' AND now()+interval '48 hours 1 minute' FROM orders WHERE id=p);
 UPDATE orders SET deadline=now() WHERE id=p;
 PERFORM expire_requests();
 ASSERT (SELECT phase='expiring' FROM orders WHERE id=p);
 PERFORM resolve(p,'expired');
 ASSERT (SELECT state='cancelled' FROM batches WHERE started_by=p);
END $$;
ROLLBACK;
BEGIN;
SET search_path=bakery,pg_catalog;
DO $$
DECLARE s uuid; p uuid;
 one_piece jsonb:='{"brown-butter":{"portions":1,"fresh":false}}';
BEGIN
 INSERT INTO slots(starts_at,ends_at,max_orders,max_batches) VALUES(now()+interval '5 hours',now()+interval '6 hours',20,3) RETURNING id INTO s;
 INSERT INTO batches(product,state,planned,actual,bake_at,sell_by) VALUES('brown-butter','baked',40,40,now(),now()+interval '10 hours');
 UPDATE ordering SET mode='manual';
 p:=request_order(s,one_piece,'local@example.com',325);
 PERFORM authorize_order(p,'pi_last');
 ASSERT (SELECT phase='review' AND deadline=now()+interval '3 hours' FROM orders WHERE id=p);
 PERFORM staff_decision(p,'decline',null,null);
 ASSERT (SELECT phase='declining' FROM orders WHERE id=p);
 PERFORM resolve(p,'cancelled');
 ASSERT (SELECT remaining=40 FROM stock WHERE planned=40);
 UPDATE ordering SET mode='automatic';
 p:=request_order(s,one_piece,'local@example.com',325);
 PERFORM authorize_order(p,'pi_auto');
 ASSERT (SELECT phase='capturing' FROM orders WHERE id=p);
 p:=request_order(s,'{"brown-butter":{"portions":24,"fresh":false}}','local@example.com',best_price('brown-butter',24));
 PERFORM authorize_order(p,'pi_large',now()+interval '1 hour');
 ASSERT (SELECT phase='review' AND deadline=now()+interval '55 minutes' FROM orders WHERE id=p);
 UPDATE slots SET starts_at=now()+interval '1 hour' WHERE id=s;
 UPDATE ordering SET mode='manual';
 BEGIN
  PERFORM request_order(s,one_piece,'test@example.com',325);
  ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='review cutoff'; END;
END $$;
ROLLBACK;
