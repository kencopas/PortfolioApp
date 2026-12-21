SET search_path = bakery, pg_catalog;

-- Minimum cost for an exact count. The zero-based array starts with zero portions.
CREATE FUNCTION best_price(sku text, qty integer) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE cost integer; costs integer[] := '[0:0]={0}';
BEGIN
  IF qty NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid quantity'; END IF;
  FOR n IN 1..qty LOOP
    SELECT min(cents + costs[n-portions]) INTO STRICT cost
    FROM prices WHERE product=sku AND portions<=n;
    costs[n] := cost;
  END LOOP;
  RETURN costs[qty];
END $$;

CREATE FUNCTION eligible(sku text, pickup slots) RETURNS SETOF stock
LANGUAGE sql STABLE AS $$
  SELECT * FROM stock WHERE product=sku AND bake_at <= pickup.starts_at
    AND sell_by >= pickup.ends_at AND remaining > 0
  ORDER BY sell_by, bake_at, id
$$;

-- One writer at a time across pickup windows because batches can span slots.
CREATE FUNCTION lock_inventory() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'use read committed for inventory writes';
  END IF;
  PERFORM pg_advisory_xact_lock(842713);
END $$;

CREATE FUNCTION quote(window_id uuid, basket jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
DECLARE
  pickup slots;
  item record;
  recipe products;
  qty integer;
  amount integer;
  fresh boolean;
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
         OR qty > recipe.planned_yield
         OR pickup.starts_at < as_of + make_interval(hours=>recipe.notice_hours) THEN
        RAISE EXCEPTION 'fresh pack unavailable';
      END IF;
      SELECT cents INTO amount FROM prices WHERE product=item.key AND portions=qty;
      needed := needed+1;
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

CREATE FUNCTION reserve(window_id uuid, basket jsonb, customer_email text, expected_cents integer)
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
      INSERT INTO batches(product,slot,started_by,state,planned,bake_at,sell_by)
        SELECT id,window_id,purchase,'held',planned_yield,pickup.starts_at,pickup.ends_at
        FROM products WHERE id=item.product RETURNING id INTO batch_id;
      INSERT INTO allocations VALUES(purchase,item.product,batch_id,item.portions);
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

-- Called only by trusted operations after payment verification or reconciliation.
CREATE FUNCTION resolve(purchase uuid, outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,bakery,pg_temp AS $$
DECLARE prior text;
BEGIN
  PERFORM lock_inventory();
  SELECT status INTO STRICT prior FROM orders WHERE id=purchase FOR UPDATE;
  IF prior=outcome THEN RETURN; END IF;
  IF prior='pending' AND outcome IN ('expired','cancelled','paid') THEN
    UPDATE batches SET state=CASE WHEN outcome='paid' THEN 'confirmed' ELSE 'cancelled' END
      WHERE started_by=purchase AND state='held';
    UPDATE orders SET status=outcome,paid_at=CASE WHEN outcome='paid' THEN now() END
      WHERE id=purchase;
  ELSIF (prior='paid' AND outcome='ready') OR (prior='ready' AND outcome='collected') THEN
    IF outcome='ready' AND EXISTS (
      SELECT FROM allocations a JOIN stock b ON b.id=a.batch
        JOIN orders o ON o.id=a.order_id JOIN slots s ON s.id=o.slot
      WHERE a.order_id=purchase AND (b.state<>'baked' OR b.shortfall>0 OR b.sell_by<s.ends_at)
    ) THEN RAISE EXCEPTION 'production incomplete'; END IF;
    UPDATE orders SET status=outcome WHERE id=purchase;
  ELSE
    RAISE EXCEPTION 'invalid order transition';
  END IF;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA bakery FROM PUBLIC;
GRANT USAGE ON SCHEMA bakery TO bakery_storefront, bakery_operations;
GRANT SELECT ON products,prices,slots TO bakery_storefront;
GRANT EXECUTE ON FUNCTION quote(uuid,jsonb), reserve(uuid,jsonb,text,integer) TO bakery_storefront;
GRANT SELECT ON ALL TABLES IN SCHEMA bakery TO bakery_operations;
GRANT EXECUTE ON FUNCTION resolve(uuid,text), lock_inventory() TO bakery_operations;
