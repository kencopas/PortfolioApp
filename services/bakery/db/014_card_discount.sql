SET search_path=bakery,pg_catalog;

ALTER TABLE orders ADD COLUMN card_discount_cents integer NOT NULL DEFAULT 0
  CHECK (card_discount_cents >= 0);
GRANT SELECT(card_discount_cents) ON orders TO bakery_payments;

-- The storefront verifies the QR token. request_order still validates the
-- full catalog price and reserves inventory under the existing lock.
CREATE FUNCTION request_card_order(window_id uuid,basket jsonb,customer_email text,
  subtotal integer,expected_cents integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE purchase uuid; discount integer;
BEGIN
  purchase:=request_order(window_id,basket,customer_email,subtotal);
  discount:=round(subtotal::numeric / 10);
  IF expected_cents IS DISTINCT FROM subtotal-discount THEN
    RAISE EXCEPTION 'discounted total changed';
  END IF;
  UPDATE orders SET total_cents=expected_cents,card_discount_cents=discount WHERE id=purchase;
  RETURN purchase;
END $$;
REVOKE EXECUTE ON FUNCTION request_card_order(uuid,jsonb,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION request_card_order(uuid,jsonb,text,integer,integer) TO bakery_storefront;
