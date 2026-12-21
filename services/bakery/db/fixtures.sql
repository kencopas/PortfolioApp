-- Synthetic review data for a dedicated local database only.
BEGIN;
SET LOCAL search_path = bakery,pg_catalog;
SET LOCAL timezone='America/New_York';
UPDATE products SET enabled=true, planned_yield=CASE WHEN portion='slice' THEN 8 ELSE 12 END,
 fresh_minimum=CASE WHEN portion='slice' THEN 4 ELSE 6 END,
 allergens=NULL WHERE NOT EXISTS(SELECT FROM slots);
INSERT INTO slots(starts_at,ends_at,max_orders,max_batches)
SELECT current_date+d+time '16:00',current_date+d+time '18:00',20,10
FROM generate_series(0,9) d
WHERE NOT EXISTS (SELECT FROM slots WHERE starts_at::date=current_date+d);
INSERT INTO batches(product,slot,state,planned,actual,bake_at,sell_by)
SELECT p.id,s.id,'baked',6,6,now()-interval '1 hour',s.ends_at+interval '2 hours'
FROM products p CROSS JOIN slots s WHERE s.starts_at::date=current_date
AND NOT EXISTS(SELECT FROM batches WHERE slot=s.id);
INSERT INTO batches(product,slot,state,planned,bake_at,sell_by)
SELECT p.id,s.id,'confirmed',9,s.starts_at-interval '2 hours',s.ends_at
FROM products p CROSS JOIN slots s WHERE s.starts_at::date=current_date+3
AND NOT EXISTS(SELECT FROM batches WHERE slot=s.id);
COMMIT;
