BEGIN;
SET search_path=bakery,pg_catalog;
DO $$
DECLARE s uuid; buyer uuid; other_id uuid; purchase_id uuid; guest uuid;
 basket jsonb:='{"brown-butter":{"portions":12,"fresh":true}}';
BEGIN
 UPDATE ordering SET mode='manual';
 INSERT INTO slots(starts_at,ends_at,max_orders,max_batches)
 VALUES(now()+interval '105 hours',now()+interval '106 hours',10,8) RETURNING id INTO s;
 INSERT INTO customers(email) VALUES('buyer@example.org') RETURNING id INTO buyer;
 ASSERT welcome_status(buyer)='verify';
 BEGIN
   PERFORM profile_order(buyer,s,basket,'buyer@example.org',3000,2700,true);
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='welcome unavailable'; END;
 UPDATE customers SET phone='+18135550123',phone_key='fingerprint' WHERE id=buyer;
 ASSERT welcome_status(buyer)='eligible';
 purchase_id:=profile_order(buyer,s,basket,'buyer@example.org',3000,2700,true);
 ASSERT welcome_status(buyer)='unavailable';
 BEGIN
   PERFORM profile_order(buyer,s,basket,'different@example.org',3000,2700,true);
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='welcome unavailable'; END;
 PERFORM resolve(purchase_id,'cancelled');
 ASSERT welcome_status(buyer)='eligible';
 purchase_id:=profile_order(buyer,s,basket,'buyer@example.org',3000,2700,true);
 PERFORM authorize_order(purchase_id,'pi_profile');
 PERFORM staff_decision(purchase_id,'accept',null,null);
 PERFORM resolve(purchase_id,'paid');
 ASSERT welcome_status(buyer)='unavailable';
 DELETE FROM customers WHERE id=buyer;
 INSERT INTO customers(phone,phone_key) VALUES('+18135550123','fingerprint') RETURNING id INTO buyer;
 ASSERT welcome_status(buyer)='unavailable';
 INSERT INTO customers(phone,phone_key,email) VALUES('+18135550124','other','other@example.org') RETURNING id INTO other_id;
 ASSERT welcome_status(other_id,'BUYER@example.org')='unavailable';
 guest:=profile_order(null,s,basket,'other@example.org',3000,3000,false);
 PERFORM authorize_order(guest,'pi_guest');
 PERFORM claim_receipts(buyer,ARRAY[guest]);
 ASSERT NOT EXISTS(SELECT FROM customer_orders WHERE purchase=guest);
 PERFORM claim_receipts(other_id,ARRAY[guest]);
 ASSERT EXISTS(SELECT FROM customer_orders WHERE purchase=guest AND customer=other_id);
 ASSERT welcome_status(other_id)='unavailable';
END $$;
ROLLBACK;
