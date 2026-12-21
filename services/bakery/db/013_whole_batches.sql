SET search_path=bakery,pg_catalog;

CREATE OR REPLACE FUNCTION request_order(window_id uuid,basket jsonb,customer_email text,expected_cents integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE cfg ordering; purchase uuid; automatic boolean; pickup timestamptz;
BEGIN
 PERFORM lock_inventory();
 SELECT * INTO STRICT cfg FROM ordering;
 IF cfg.mode='paused' THEN RAISE EXCEPTION 'ordering paused'; END IF;
 purchase:=reserve(window_id,basket,customer_email,expected_cents);
 -- Validate the actual production reserved under the inventory lock. Any
 -- exception rolls back the whole reservation before checkout can begin.
 IF EXISTS (SELECT FROM batches b JOIN allocations a ON a.batch=b.id
            WHERE b.started_by=purchase AND a.portions<>b.planned) THEN
   RAISE EXCEPTION 'whole batches only';
 END IF;
 IF (SELECT count(*) FROM batches WHERE started_by=purchase)>6 THEN
   RAISE EXCEPTION 'batch limit';
 END IF;
 SELECT starts_at INTO STRICT pickup FROM slots WHERE id=window_id;
 SELECT cfg.mode='automatic' AND sum(a.portions)<cfg.large_at AND bool_and(b.state='baked')
 INTO automatic FROM allocations a JOIN batches b ON b.id=a.batch WHERE a.order_id=purchase;
 IF NOT automatic AND review_cutoff(pickup)<=clock_timestamp() THEN
   RAISE EXCEPTION 'review cutoff';
 END IF;
 UPDATE orders SET phase='checkout',auto_accept=automatic,original_slot=window_id,
   deadline=CASE WHEN automatic THEN pickup ELSE review_cutoff(pickup) END
 WHERE id=purchase;
 RETURN purchase;
END $$;
