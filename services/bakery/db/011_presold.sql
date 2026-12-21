SET search_path=bakery,pg_catalog;

-- The existing stock view subtracts adjustments from both planned and actual yield.
ALTER TABLE adjustments DROP CONSTRAINT adjustments_kind_check,
 ADD CHECK (kind IN ('walk_up','waste','presold'));

CREATE FUNCTION schedule_batch(sku text, quantity integer, ready_at timestamptz, sold integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE batch_id uuid;
BEGIN
 IF sold IS NULL OR sold NOT BETWEEN 0 AND quantity THEN
   RAISE EXCEPTION 'invalid presold quantity';
 END IF;
 batch_id := schedule_batch(sku,quantity,ready_at);
 IF sold>0 THEN
   INSERT INTO adjustments(batch,kind,portions,reason)
   VALUES(batch_id,'presold',sold,'Sold outside the website before scheduling');
 END IF;
 RETURN batch_id;
END $$;
REVOKE EXECUTE ON FUNCTION schedule_batch(text,integer,timestamptz,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION schedule_batch(text,integer,timestamptz,integer) TO bakery_operations;
