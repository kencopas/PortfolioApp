SET search_path = bakery, pg_catalog;
-- A full test refund can return inventory while preserving the original bake.
DO $$
DECLARE purchase uuid;
BEGIN
 SELECT id INTO STRICT purchase FROM orders WHERE status='paid' AND total_cents=1600;
 ASSERT (SELECT count(*)=1 FROM confirmations WHERE order_id=purchase);
 PERFORM record_refund(purchase,true,'test refund');
 ASSERT (SELECT remaining=5 FROM stock WHERE started_by=purchase);
 BEGIN
   PERFORM resolve(purchase,'ready');
   ASSERT false;
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='already refunded'; END;
END $$;
