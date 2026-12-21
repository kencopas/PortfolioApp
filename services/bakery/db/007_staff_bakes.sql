SET search_path = bakery, pg_catalog;

-- Provisional quality windows in elapsed hours. Review against each recipe
-- and packaging before using these estimates outside the test kitchen.
ALTER TABLE products ADD COLUMN shelf_life_hours integer NOT NULL DEFAULT 24
  CHECK (shelf_life_hours > 0);
UPDATE products SET shelf_life_hours = CASE
  WHEN id='shortbread' THEN 120
  WHEN id IN ('brown-butter','christmas-sugar','gingerbread','blossom') THEN 72
  WHEN portion='brownie' OR id IN ('banana','oatmeal','raspberry','hearts') THEN 48
  ELSE 24
END;

-- A staff bake is shared inventory. Only customer-initiated bakes require
-- a production reservation against a particular pickup window.
ALTER TABLE batches ALTER COLUMN slot DROP NOT NULL;
ALTER TABLE batches ADD CHECK (started_by IS NULL OR slot IS NOT NULL);

CREATE FUNCTION schedule_batch(sku text, quantity integer, ready_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE batch_id uuid;
BEGIN
  PERFORM lock_inventory();
  IF ready_at <= clock_timestamp() THEN RAISE EXCEPTION 'expected future finish'; END IF;
  INSERT INTO batches(product,state,planned,bake_at,sell_by)
    SELECT id,'confirmed',quantity,ready_at,ready_at+make_interval(hours=>shelf_life_hours)
    FROM products WHERE id=sku RETURNING id INTO STRICT batch_id;
  RETURN batch_id;
END $$;

CREATE FUNCTION record_yield(batch_id uuid, yield_count integer, baked timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE hours_to_sell integer;
BEGIN
  PERFORM lock_inventory();
  SELECT p.shelf_life_hours INTO STRICT hours_to_sell
    FROM batches b JOIN products p ON p.id=b.product WHERE b.id=batch_id;
  PERFORM record_yield(batch_id,yield_count,baked,baked+make_interval(hours=>hours_to_sell));
END $$;

REVOKE INSERT ON batches FROM bakery_operations;
REVOKE EXECUTE ON FUNCTION record_yield(uuid,integer,timestamptz,timestamptz) FROM bakery_operations;
REVOKE EXECUTE ON FUNCTION schedule_batch(text,integer,timestamptz),
  record_yield(uuid,integer,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION schedule_batch(text,integer,timestamptz),
  record_yield(uuid,integer,timestamptz) TO bakery_operations;
