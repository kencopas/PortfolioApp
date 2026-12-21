SET search_path = bakery, pg_catalog;

CREATE OR REPLACE VIEW availability AS
WITH capacity AS (
  SELECT s.*,
    greatest(0,s.max_batches - (SELECT count(*) FROM batches b
      WHERE b.slot=s.id AND b.state<>'cancelled')) AS open_batches
  FROM slots s
  WHERE NOT s.closed AND s.starts_at>statement_timestamp()
    AND s.max_orders>(SELECT count(*) FROM orders o WHERE o.slot=s.id
      AND o.status NOT IN ('expired','cancelled'))
)
SELECT s.id AS slot, p.id AS product,
  coalesce(sum(b.remaining) FILTER (WHERE b.state='baked'),0) AS ready,
  coalesce(sum(b.remaining) FILTER (WHERE b.state='confirmed'),0) AS upcoming,
  CASE WHEN s.open_batches>0 AND s.starts_at>=statement_timestamp()+make_interval(hours=>p.notice_hours)
    THEN p.fresh_minimum END AS minimum_to_bake, s.open_batches
FROM capacity s CROSS JOIN products p
LEFT JOIN stock b ON b.product=p.id AND b.bake_at<=s.starts_at AND b.sell_by>=s.ends_at
WHERE p.enabled AND p.ordering_dates @> (statement_timestamp() AT TIME ZONE 'America/New_York')::date
  AND p.pickup_dates @> (s.starts_at AT TIME ZONE 'America/New_York')::date
GROUP BY s.id,p.id,s.open_batches,s.starts_at;

CREATE OR REPLACE FUNCTION quote(window_id uuid, basket jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
DECLARE
  pickup slots;
  item record;
  recipe products;
  qty integer;
  amount integer;
  fresh boolean;
  whole integer;
  last_size integer;
  needed integer := 0;
  total integer := 0;
  result jsonb := '[]';
  as_of timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO pickup FROM slots WHERE id=window_id AND NOT closed AND starts_at>as_of;
  IF NOT FOUND OR (SELECT count(*) FROM orders WHERE slot=window_id
      AND status NOT IN ('expired','cancelled')) >= pickup.max_orders THEN
    RAISE EXCEPTION 'pickup unavailable';
  END IF;
  IF basket IS NULL OR jsonb_typeof(basket)<>'object' OR basket='{}' THEN
    RAISE EXCEPTION 'invalid basket';
  END IF;
  FOR item IN SELECT * FROM jsonb_each(basket) LOOP
    IF jsonb_typeof(item.value)<>'object' OR
       jsonb_typeof(item.value->'portions') IS DISTINCT FROM 'number' OR
       jsonb_typeof(item.value->'fresh') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'invalid line';
    END IF;
    qty := (item.value->>'portions')::integer;
    fresh := (item.value->>'fresh')::boolean;
    IF qty NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid quantity'; END IF;
    SELECT * INTO recipe FROM products WHERE id=item.key AND enabled
      AND ordering_dates @> (as_of AT TIME ZONE 'America/New_York')::date
      AND pickup_dates @> (pickup.starts_at AT TIME ZONE 'America/New_York')::date;
    IF NOT FOUND THEN RAISE EXCEPTION 'product unavailable'; END IF;
    IF fresh THEN
      IF recipe.fresh_minimum IS NULL OR qty < recipe.fresh_minimum
         OR pickup.starts_at < as_of + make_interval(hours=>recipe.notice_hours) THEN
        RAISE EXCEPTION 'fresh pack unavailable';
      END IF;
      -- All but the final batch are full. The final size must be a listed tier.
      whole := (qty-1)/recipe.planned_yield;
      last_size := qty-whole*recipe.planned_yield;
      IF last_size < recipe.fresh_minimum THEN RAISE EXCEPTION 'fresh pack unavailable'; END IF;
      SELECT cents INTO amount FROM prices WHERE product=item.key AND portions=last_size;
      IF whole>0 THEN
        amount := amount + whole*(SELECT cents FROM prices WHERE product=item.key AND portions=recipe.planned_yield);
      END IF;
      needed := needed+whole+1;
    ELSE
      IF (SELECT coalesce(sum(remaining),0) FROM eligible(item.key,pickup)) < qty THEN
        RAISE EXCEPTION 'insufficient stock';
      END IF;
      amount := best_price(item.key,qty);
    END IF;
    IF amount IS NULL THEN RAISE EXCEPTION 'unpriced quantity'; END IF;
    total := total + amount;
    result := result || jsonb_build_object('product',item.key,'name',recipe.name,
      'portions',qty,'fresh',fresh,'cents',amount);
  END LOOP;
  IF needed > 0 AND needed + (SELECT count(*) FROM batches WHERE slot=window_id AND state<>'cancelled')
     > pickup.max_batches THEN RAISE EXCEPTION 'production full'; END IF;
  RETURN jsonb_build_object('total_cents',total,'lines',result);
END $$;

CREATE OR REPLACE FUNCTION reserve(window_id uuid, basket jsonb, customer_email text, expected_cents integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
DECLARE
  pricing jsonb;
  purchase uuid;
  pickup slots;
  item record;
  source stock;
  batch_id uuid;
  outstanding integer;
  taken integer;
BEGIN
  PERFORM lock_inventory();
  pricing := quote(window_id,basket);
  IF expected_cents IS DISTINCT FROM (pricing->>'total_cents')::integer THEN
    RAISE EXCEPTION 'price changed';
  END IF;
  SELECT * INTO STRICT pickup FROM slots WHERE id=window_id;
  INSERT INTO orders(slot,email,total_cents) VALUES(window_id,customer_email,expected_cents)
    RETURNING id INTO purchase;
  FOR item IN SELECT * FROM jsonb_to_recordset(pricing->'lines')
      AS x(product text,name text,portions integer,fresh boolean,cents integer) LOOP
    INSERT INTO lines VALUES(purchase,item.product,item.name,item.portions,item.fresh,item.cents);
    IF item.fresh THEN
      -- Until staff record actual times, guarantee freshness only for this window.
      outstanding := item.portions;
      WHILE outstanding>0 LOOP
        INSERT INTO batches(product,slot,started_by,state,planned,bake_at,sell_by)
          SELECT id,window_id,purchase,'held',planned_yield,pickup.starts_at,pickup.ends_at
          FROM products WHERE id=item.product RETURNING id,least(planned,outstanding) INTO STRICT batch_id,taken;
        INSERT INTO allocations VALUES(purchase,item.product,batch_id,taken);
        outstanding := outstanding-taken;
      END LOOP;
    ELSE
      outstanding := item.portions;
      FOR source IN SELECT * FROM eligible(item.product,pickup) ORDER BY sell_by,bake_at,id LOOP
        taken := least(outstanding,source.remaining);
        INSERT INTO allocations VALUES(purchase,item.product,source.id,taken);
        outstanding := outstanding-taken;
        EXIT WHEN outstanding=0;
      END LOOP;
      IF outstanding<>0 THEN RAISE EXCEPTION 'insufficient stock'; END IF;
    END IF;
  END LOOP;
  RETURN purchase;
END $$;
