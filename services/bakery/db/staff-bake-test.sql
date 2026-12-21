BEGIN;
SET LOCAL search_path = bakery,pg_catalog;
SET LOCAL timezone = 'America/New_York';
SET LOCAL ROLE bakery_operations;
DO $$
DECLARE
  batch uuid;
  finish timestamptz := now()+interval '14 days';
  pickup uuid;
BEGIN
  UPDATE products SET enabled=true WHERE id='blueberry';
  -- No matching pickup exists yet.
  batch := schedule_batch('blueberry', 10, finish);
  ASSERT (SELECT slot IS NULL AND planned=10 AND bake_at=finish AND sell_by=finish+interval '24 hours' FROM batches WHERE id=batch);
  INSERT INTO slots(starts_at,ends_at,max_orders,max_batches)
    VALUES(finish,finish+interval '24 hours',5,0) RETURNING id INTO pickup;
  ASSERT (SELECT upcoming=10 FROM availability WHERE product='blueberry' AND slot=pickup);
  UPDATE slots SET ends_at=ends_at+interval '1 minute' WHERE id=pickup;
  ASSERT (SELECT upcoming=0 FROM availability WHERE product='blueberry' AND slot=pickup);
  PERFORM record_yield(batch,9,now()-interval '1 hour');
  ASSERT (SELECT actual=9 AND sell_by=now()+interval '23 hours' FROM batches WHERE id=batch);
  batch := schedule_batch('shortbread', 12, finish);
  ASSERT (SELECT sell_by=finish+interval '120 hours' FROM batches WHERE id=batch);
  BEGIN
    PERFORM schedule_batch('blueberry',1,now()-interval '1 hour');
    ASSERT false;
  EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='expected future finish'; END;
END $$;
ROLLBACK;

BEGIN;
SET LOCAL search_path=bakery,pg_catalog;
SET LOCAL ROLE bakery_operations;
DO $$
DECLARE
  batch uuid;
  finish timestamptz := now()+interval '10 days';
  pickup uuid;
  invalid integer;
BEGIN
  UPDATE products SET enabled=true WHERE id='blueberry';
  INSERT INTO slots(starts_at,ends_at,max_orders,max_batches)
    VALUES(finish,finish+interval '1 hour',5,0) RETURNING id INTO pickup;
  FOREACH invalid IN ARRAY ARRAY[-1,13] LOOP
    BEGIN
      PERFORM schedule_batch('blueberry',12,finish,invalid);
      ASSERT false;
    EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='invalid presold quantity'; END;
  END LOOP;
  batch:=schedule_batch('blueberry',12,finish,6);
  ASSERT (SELECT planned=12 AND remaining=6 FROM stock WHERE id=batch);
  ASSERT (SELECT upcoming=6 FROM availability WHERE slot=pickup AND product='blueberry');
  PERFORM schedule_batch('blueberry',8,finish,8);
  ASSERT (SELECT upcoming=6 FROM availability WHERE slot=pickup AND product='blueberry');
  PERFORM record_yield(batch,11,now()-interval '1 minute');
  ASSERT (SELECT actual=11 AND remaining=5 FROM stock WHERE id=batch);
  batch:=schedule_batch('blueberry',12,finish,6);
  PERFORM record_yield(batch,5,now()-interval '1 minute');
  ASSERT (SELECT remaining=0 AND shortfall=1 FROM stock WHERE id=batch);
END $$;
ROLLBACK;
