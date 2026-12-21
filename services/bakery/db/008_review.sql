SET search_path=bakery,pg_catalog;
CREATE TABLE ordering (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 mode text NOT NULL DEFAULT 'manual' CHECK(mode IN ('manual','automatic','paused')),
 large_at int NOT NULL DEFAULT 24 CHECK(large_at BETWEEN 1 AND 10000)
);
INSERT INTO ordering DEFAULT VALUES;
GRANT SELECT ON ordering TO bakery_operations,bakery_storefront;
GRANT UPDATE(mode,large_at) ON ordering TO bakery_operations;

-- Keep stock held under the existing pending status through payment settlement.
ALTER TABLE orders ADD COLUMN phase text CHECK(phase IN
 ('checkout','review','proposed','capturing','declining','expiring')),
 ADD COLUMN auto_accept boolean NOT NULL DEFAULT false,
 ADD COLUMN intent text UNIQUE,
 ADD COLUMN deadline timestamptz,
 ADD COLUMN proposal text CHECK(length(proposal)<=500),
 ADD COLUMN original_slot uuid REFERENCES slots;
GRANT SELECT(phase,auto_accept,intent,deadline,proposal,original_slot) ON orders TO bakery_payments;

CREATE FUNCTION review_cutoff(pickup timestamptz) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
 SELECT pickup-CASE WHEN pickup<=statement_timestamp()+interval '24 hours'
    THEN interval '2 hours' ELSE interval '24 hours' END
$$;
CREATE FUNCTION request_order(window_id uuid,basket jsonb,customer_email text,expected_cents integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE cfg ordering; purchase uuid; automatic boolean; pickup timestamptz;
BEGIN
 PERFORM lock_inventory();
 SELECT * INTO STRICT cfg FROM ordering;
 IF cfg.mode='paused' THEN RAISE EXCEPTION 'ordering paused'; END IF;
 purchase:=reserve(window_id,basket,customer_email,expected_cents);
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

CREATE FUNCTION authorize_order(purchase uuid,pi text,hold_until timestamptz DEFAULT NULL, authorized_at timestamptz DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 PERFORM lock_inventory();
 hold_until:=least(coalesce(authorized_at,clock_timestamp())+interval '48 hours',hold_until-interval '5 minutes');
 UPDATE orders SET intent=pi,deadline=least(deadline,hold_until),
 phase=CASE WHEN least(deadline,hold_until)<=clock_timestamp() THEN 'expiring'
            WHEN auto_accept THEN 'capturing' ELSE 'review' END
 WHERE id=purchase AND phase='checkout' AND status='pending' AND pi IS NOT NULL;
END $$;

CREATE FUNCTION staff_decision(purchase uuid,decision text,details text,new_slot uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE o orders; target slots;
BEGIN
 PERFORM lock_inventory();
 SELECT * INTO STRICT o FROM orders WHERE id=purchase AND status='pending'
   AND deadline>clock_timestamp() AND (phase='review' OR (phase='proposed' AND decision='decline')) FOR UPDATE;
 IF decision IN ('accept','decline') THEN
   UPDATE orders SET phase=CASE WHEN decision='accept' THEN 'capturing' ELSE 'declining' END WHERE id=purchase;
 ELSIF decision='propose' AND length(btrim(details))>0 THEN
   SELECT * INTO STRICT target FROM slots WHERE id=coalesce(new_slot,o.slot);
   IF target.id<>o.slot THEN
     IF target.closed OR review_cutoff(target.starts_at)<=clock_timestamp()
       OR (SELECT count(*) FROM orders WHERE slot=target.id AND status NOT IN ('expired','cancelled'))>=target.max_orders
       OR (SELECT count(*) FROM batches WHERE (slot=target.id OR started_by=purchase) AND state<>'cancelled')>target.max_batches
       OR EXISTS (SELECT FROM allocations a JOIN batches b ON b.id=a.batch JOIN products p ON p.id=a.product
         WHERE a.order_id=purchase AND (NOT (p.pickup_dates @> (target.starts_at AT TIME ZONE 'America/New_York')::date)
         OR CASE WHEN b.started_by=purchase THEN target.starts_at<clock_timestamp()+make_interval(hours=>p.notice_hours)
           ELSE b.bake_at>target.starts_at OR b.sell_by<target.ends_at END))
       THEN RAISE EXCEPTION 'pickup unavailable'; END IF;
     UPDATE batches SET slot=target.id,bake_at=target.starts_at,sell_by=target.ends_at WHERE started_by=purchase AND state='held';
   END IF;
   UPDATE orders SET phase='proposed',proposal=btrim(details),slot=target.id,
     deadline=least(deadline,review_cutoff(target.starts_at)) WHERE id=purchase;
 ELSE RAISE EXCEPTION 'invalid decision'; END IF;
END $$;

CREATE FUNCTION customer_decision(purchase uuid,approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 PERFORM lock_inventory();
 UPDATE orders SET phase=CASE WHEN approve THEN 'capturing' ELSE 'declining' END
 WHERE id=purchase AND phase='proposed' AND status='pending' AND deadline>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'proposal closed'; END IF;
END $$;

CREATE FUNCTION expire_requests() RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 PERFORM lock_inventory();
 UPDATE orders SET phase='expiring' WHERE phase IN ('review','proposed')
   AND status='pending' AND deadline<=clock_timestamp();
END $$;

REVOKE EXECUTE ON FUNCTION request_order(uuid,jsonb,text,integer),authorize_order(uuid,text,timestamptz,timestamptz),
 staff_decision(uuid,text,text,uuid),customer_decision(uuid,boolean),expire_requests() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION reserve(uuid,jsonb,text,integer) FROM bakery_storefront;
GRANT EXECUTE ON FUNCTION request_order(uuid,jsonb,text,integer) TO bakery_storefront;
GRANT EXECUTE ON FUNCTION staff_decision(uuid,text,text,uuid) TO bakery_operations;
GRANT EXECUTE ON FUNCTION authorize_order(uuid,text,timestamptz,timestamptz),customer_decision(uuid,boolean),expire_requests() TO bakery_payments;

-- The kitchen may advance fulfillment but only the payment worker can
-- finalize a hold after Stripe confirms the outcome.
CREATE FUNCTION fulfill(purchase uuid,outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
BEGIN
 IF outcome NOT IN ('ready','collected') THEN RAISE EXCEPTION 'invalid fulfillment'; END IF;
 PERFORM resolve(purchase,outcome);
END $$;
REVOKE EXECUTE ON FUNCTION resolve(uuid,text) FROM bakery_operations;
REVOKE EXECUTE ON FUNCTION fulfill(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fulfill(uuid,text) TO bakery_operations;
