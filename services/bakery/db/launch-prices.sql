-- One-time production initialization. Reviewed price totals in cents.
-- Run against a new, paused catalog only. Leave live staff changes intact.
BEGIN;
SET LOCAL search_path=bakery,pg_catalog;
SELECT lock_inventory();
DO $$ BEGIN
 IF (SELECT mode FROM ordering)<>'paused' OR EXISTS(SELECT FROM products WHERE enabled)
    OR EXISTS(SELECT FROM orders) OR EXISTS(SELECT FROM batches) OR EXISTS(SELECT FROM slots)
 THEN RAISE EXCEPTION 'expected an empty paused catalog'; END IF;
END $$;
CREATE TEMP TABLE final_prices(category text, name text, portion text, yield_count int, qty int, cents int, PRIMARY KEY(name,qty)) ON COMMIT DROP;
INSERT INTO final_prices VALUES
('Regular','Blueberry Muffins','muffin',12,1,350),
('Regular','Blueberry Muffins','muffin',12,3,950),
('Regular','Blueberry Muffins','muffin',12,6,1800),
('Regular','Blueberry Muffins','muffin',12,12,3500),
('Regular','Brown Butter Chocolate Chip Cookies','cookie',12,1,300),
('Regular','Brown Butter Chocolate Chip Cookies','cookie',12,3,850),
('Regular','Brown Butter Chocolate Chip Cookies','cookie',12,6,1600),
('Regular','Brown Butter Chocolate Chip Cookies','cookie',12,12,3100),
('Regular','Chocolate Chip Banana Bread','slice',8,1,300),
('Regular','Chocolate Chip Banana Bread','slice',8,4,1050),
('Regular','Chocolate Chip Banana Bread','slice',8,8,2000),
('Regular','Classic Fudge Brownies','brownie',12,1,375),
('Regular','Classic Fudge Brownies','brownie',12,3,1050),
('Regular','Classic Fudge Brownies','brownie',12,6,2000),
('Regular','Classic Fudge Brownies','brownie',12,12,3900),
('Regular','Lemon Lavender Shortbread','piece',12,1,250),
('Regular','Lemon Lavender Shortbread','piece',12,3,700),
('Regular','Lemon Lavender Shortbread','piece',12,6,1300),
('Regular','Lemon Lavender Shortbread','piece',12,12,2550),
('Regular','Raspberry Thumbprint Cookies','cookie',12,1,300),
('Regular','Raspberry Thumbprint Cookies','cookie',12,3,850),
('Regular','Raspberry Thumbprint Cookies','cookie',12,6,1600),
('Regular','Raspberry Thumbprint Cookies','cookie',12,12,3100),
('Christmas','Christmas Sugar Cookies','cookie',12,1,300),
('Christmas','Christmas Sugar Cookies','cookie',12,3,850),
('Christmas','Christmas Sugar Cookies','cookie',12,6,1600),
('Christmas','Christmas Sugar Cookies','cookie',12,12,3100),
('Christmas','Gingerbread Chocolate Chip Cookies','cookie',12,1,300),
('Christmas','Gingerbread Chocolate Chip Cookies','cookie',12,3,850),
('Christmas','Gingerbread Chocolate Chip Cookies','cookie',12,6,1600),
('Christmas','Gingerbread Chocolate Chip Cookies','cookie',12,12,3100),
('Christmas','Iced Gingerbread Oatmeal Cookies','cookie',12,1,350),
('Christmas','Iced Gingerbread Oatmeal Cookies','cookie',12,3,950),
('Christmas','Iced Gingerbread Oatmeal Cookies','cookie',12,6,1800),
('Christmas','Iced Gingerbread Oatmeal Cookies','cookie',12,12,3500),
('Christmas','Peppermint Fudge Brownies','brownie',12,1,400),
('Christmas','Peppermint Fudge Brownies','brownie',12,3,1100),
('Christmas','Peppermint Fudge Brownies','brownie',12,6,2100),
('Christmas','Peppermint Fudge Brownies','brownie',12,12,4100),
('Valentine’s','Pink Blossom Sugar Cookies','cookie',12,1,300),
('Valentine’s','Pink Blossom Sugar Cookies','cookie',12,3,850),
('Valentine’s','Pink Blossom Sugar Cookies','cookie',12,6,1600),
('Valentine’s','Pink Blossom Sugar Cookies','cookie',12,12,3100),
('Valentine’s','Red Velvet Pound Cake','slice',8,1,400),
('Valentine’s','Red Velvet Pound Cake','slice',8,4,1400),
('Valentine’s','Red Velvet Pound Cake','slice',8,8,2700),
('Valentine’s','Strawberry Glazed Pound Cake','slice',8,1,375),
('Valentine’s','Strawberry Glazed Pound Cake','slice',8,4,1300),
('Valentine’s','Strawberry Glazed Pound Cake','slice',8,8,2500),
('Valentine’s','Strawberry-Iced Heart Thumbprint Cookies','cookie',12,1,350),
('Valentine’s','Strawberry-Iced Heart Thumbprint Cookies','cookie',12,3,950),
('Valentine’s','Strawberry-Iced Heart Thumbprint Cookies','cookie',12,6,1800),
('Valentine’s','Strawberry-Iced Heart Thumbprint Cookies','cookie',12,12,3500),
('Valentine’s','Valentine’s Brownies','brownie',12,1,400),
('Valentine’s','Valentine’s Brownies','brownie',12,3,1100),
('Valentine’s','Valentine’s Brownies','brownie',12,6,2100),
('Valentine’s','Valentine’s Brownies','brownie',12,12,4100);
UPDATE prices c SET cents=f.cents FROM products p JOIN final_prices f
 ON (p.name,p.category,p.portion)=(f.name,f.category,f.portion)
 WHERE c.product=p.id AND c.portions=f.qty;
UPDATE products p SET enabled=true,planned_yield=f.yield_count,fresh_minimum=f.yield_count
 FROM final_prices f WHERE p.name=f.name AND f.qty=f.yield_count;
DO $$ BEGIN
 IF (SELECT count(*) FROM prices)<>57 OR (SELECT count(*) FROM products WHERE enabled)<>15
 OR (SELECT count(*) FROM final_prices f JOIN products p ON (p.name,p.category,p.portion,p.planned_yield)=(f.name,f.category,f.portion,f.yield_count)
 JOIN prices c ON (c.product,c.portions,c.cents)=(p.id,f.qty,f.cents) WHERE best_price(p.id,f.qty)=f.cents)<>57
 THEN RAISE EXCEPTION 'price or product mismatch'; END IF;
END $$;
COMMIT;
