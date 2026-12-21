SET search_path = bakery, pg_catalog;
INSERT INTO products(id,name,category,portion) VALUES
('brown-butter','Brown Butter Chocolate Chip Cookies','Regular','cookie'),
('shortbread','Lemon Lavender Shortbread','Regular','piece'),
('raspberry','Raspberry Thumbprint Cookies','Regular','cookie'),
('fudge','Classic Fudge Brownies','Regular','brownie'),
('banana','Chocolate Chip Banana Bread','Regular','slice'),
('blueberry','Blueberry Muffins','Regular','muffin'),
('oatmeal','Iced Gingerbread Oatmeal Cookies','Christmas','cookie'),
('christmas-sugar','Christmas Sugar Cookies','Christmas','cookie'),
('gingerbread','Gingerbread Chocolate Chip Cookies','Christmas','cookie'),
('peppermint','Peppermint Fudge Brownies','Christmas','brownie'),
('hearts','Strawberry-Iced Heart Thumbprint Cookies','Valentine’s','cookie'),
('valentines','Valentine’s Brownies','Valentine’s','brownie'),
('blossom','Pink Blossom Sugar Cookies','Valentine’s','cookie'),
('strawberry','Strawberry Glazed Pound Cake','Valentine’s','slice'),
('red-velvet','Red Velvet Pound Cake','Valentine’s','slice');

INSERT INTO prices
SELECT id, size, amount FROM (VALUES
 ('brown-butter',325,900,1600,3000),
 ('shortbread',250,700,1300,2400),
 ('raspberry',300,850,1500,2800),
 ('fudge',375,1050,2000,3600),
 ('blueberry',350,1000,1800,3300),
 ('oatmeal',350,1000,1800,3300),
 ('christmas-sugar',325,900,1600,3000),
 ('gingerbread',325,900,1600,3000),
 ('peppermint',400,1150,2100,3900),
 ('hearts',350,1000,1800,3300),
 ('valentines',400,1150,2100,3900),
 ('blossom',325,900,1600,3000)
) t(id,single,triple,half,dozen)
CROSS JOIN LATERAL (VALUES (1,single),(3,triple),(6,half),(12,dozen)) p(size,amount);

INSERT INTO prices VALUES
('banana',1,300),('banana',4,1000),('banana',8,1800),
('strawberry',1,375),('strawberry',4,1300),('strawberry',8,2300),
('red-velvet',1,400),('red-velvet',4,1400),('red-velvet',8,2500);
