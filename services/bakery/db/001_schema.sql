CREATE SCHEMA bakery;
REVOKE ALL ON SCHEMA bakery FROM PUBLIC;
SET search_path = bakery, pg_catalog;
ALTER DEFAULT PRIVILEGES IN SCHEMA bakery REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
CREATE ROLE bakery_storefront NOLOGIN;
CREATE ROLE bakery_operations NOLOGIN;

CREATE TABLE products (
  id text PRIMARY KEY,
  name text UNIQUE NOT NULL,
  category text NOT NULL,
  portion text NOT NULL,
  photo_url text,
  ingredients text,
  allergens text[],
  enabled boolean NOT NULL DEFAULT false,
  ordering_dates daterange NOT NULL DEFAULT '(,)',
  pickup_dates daterange NOT NULL DEFAULT '(,)',
  notice_hours integer NOT NULL DEFAULT 48 CHECK (notice_hours >= 0),
  planned_yield integer CHECK (planned_yield > 0),
  fresh_minimum integer CHECK (fresh_minimum > 1),
  CHECK (fresh_minimum IS NULL OR
         (planned_yield IS NOT NULL AND fresh_minimum <= planned_yield))
);
CREATE TABLE prices (
  product text REFERENCES products,
  portions integer CHECK (portions > 0),
  cents integer NOT NULL CHECK (cents > 0),
  PRIMARY KEY (product, portions)
);
ALTER TABLE products ADD FOREIGN KEY (id, fresh_minimum)
  REFERENCES prices(product, portions);

CREATE TABLE slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  max_orders integer NOT NULL CHECK (max_orders > 0),
  max_batches integer NOT NULL CHECK (max_batches >= 0),
  closed boolean NOT NULL DEFAULT false
);
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slot uuid NOT NULL REFERENCES slots,
  created_at timestamptz NOT NULL DEFAULT now(),
  review_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','ready','collected','expired','cancelled')),
  email text NOT NULL CHECK (btrim(email) <> ''),
  total_cents integer NOT NULL CHECK (total_cents > 0),
  checkout_session text UNIQUE,
  paid_at timestamptz,
  CHECK ((status IN ('paid','ready','collected')) = (paid_at IS NOT NULL))
);
CREATE INDEX orders_slot ON orders(slot, status);
CREATE INDEX pending_review ON orders(review_at) WHERE status = 'pending';
CREATE TABLE lines (
  order_id uuid REFERENCES orders,
  product text REFERENCES products,
  name text NOT NULL,
  portions integer NOT NULL CHECK (portions > 0),
  fresh boolean NOT NULL,
  cents integer NOT NULL CHECK (cents > 0),
  PRIMARY KEY (order_id, product)
);
CREATE TABLE batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product text NOT NULL REFERENCES products,
  slot uuid NOT NULL REFERENCES slots,
  started_by uuid,
  FOREIGN KEY (started_by, product) REFERENCES lines,
  state text NOT NULL CHECK (state IN ('held','confirmed','baked','cancelled')),
  planned integer NOT NULL CHECK (planned > 0),
  actual integer CHECK (actual >= 0),
  bake_at timestamptz NOT NULL,
  sell_by timestamptz NOT NULL CHECK (sell_by > bake_at),
  CHECK ((state = 'baked') = (actual IS NOT NULL)),
  CHECK (state <> 'held' OR started_by IS NOT NULL),
  UNIQUE (id, product)
);
CREATE INDEX batches_slot ON batches(slot, state);
CREATE INDEX batches_origin ON batches(started_by);
CREATE TABLE allocations (
  order_id uuid,
  product text,
  batch uuid,
  portions integer NOT NULL CHECK (portions > 0),
  PRIMARY KEY (order_id, batch),
  FOREIGN KEY (order_id, product) REFERENCES lines,
  FOREIGN KEY (batch, product) REFERENCES batches(id, product)
);
CREATE INDEX allocations_batch ON allocations(batch);
CREATE TABLE adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch uuid NOT NULL REFERENCES batches,
  kind text NOT NULL CHECK (kind IN ('walk_up','waste')),
  portions integer NOT NULL CHECK (portions > 0),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX adjustments_batch ON adjustments(batch);

-- Pending allocations remain held until explicitly reconciled, even after review_at.
CREATE VIEW stock AS
SELECT b.*, greatest(balance, 0) AS remaining, greatest(-balance, 0) AS shortfall
FROM batches b
CROSS JOIN LATERAL (
  SELECT coalesce(b.actual,b.planned)
    - coalesce((SELECT sum(a.portions) FROM allocations a JOIN orders o ON o.id=a.order_id
                WHERE a.batch=b.id AND o.status NOT IN ('expired','cancelled')),0)
    - coalesce((SELECT sum(portions) FROM adjustments WHERE batch=b.id),0) AS balance
) counts
WHERE b.state IN ('confirmed','baked');
