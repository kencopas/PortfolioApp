SET search_path=bakery,pg_catalog;

CREATE TABLE customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL DEFAULT '' CHECK(length(name)<=80),
 phone text UNIQUE,
 phone_key text UNIQUE,
 email text UNIQUE,
 CHECK(phone IS NOT NULL OR email IS NOT NULL),
 CHECK((phone IS NULL)=(phone_key IS NULL))
);
CREATE TABLE customer_sessions (
 digest text PRIMARY KEY,
 customer uuid NOT NULL REFERENCES customers ON DELETE CASCADE,
 created timestamptz DEFAULT now() NOT NULL,
 expires timestamptz DEFAULT now()+interval '30 days' NOT NULL
);
CREATE INDEX session_customer ON customer_sessions(customer);
CREATE TABLE verification_limits (
 bucket text PRIMARY KEY, hits int NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE customer_orders (
 purchase uuid PRIMARY KEY REFERENCES orders,
 customer uuid REFERENCES customers ON DELETE SET NULL,
 -- Retain a keyed fingerprint after profile deletion to prevent repeat claims.
 phone_key text
);
CREATE INDEX purchases_by_customer ON customer_orders(customer);
CREATE INDEX purchases_by_phone ON customer_orders(phone_key);
CREATE INDEX purchases_by_email ON orders(lower(email));
GRANT SELECT,INSERT,UPDATE,DELETE ON customers,customer_sessions,verification_limits TO bakery_storefront;
GRANT SELECT ON customer_orders TO bakery_storefront;

CREATE FUNCTION welcome_status(account uuid,contact text DEFAULT NULL) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
 SELECT CASE WHEN c.phone_key IS NULL THEN 'verify'
 WHEN EXISTS (
   SELECT FROM orders o LEFT JOIN customer_orders co ON co.purchase=o.id
   WHERE (co.customer=c.id OR co.phone_key=c.phone_key OR lower(o.email) IN (c.email,lower(contact)))
     AND o.status NOT IN ('expired','cancelled')
 ) THEN 'unavailable' ELSE 'eligible' END
 FROM customers c WHERE c.id=account
$$;

-- Serialize eligibility with inventory and order creation. Pending orders
-- reserve the offer. Payment, cancellation and expiry use existing transitions.
CREATE FUNCTION profile_order(account uuid,window_id uuid,basket jsonb,contact text,
 subtotal integer,expected integer,discounted boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
DECLARE purchase_id uuid; fingerprint text;
BEGIN
 PERFORM lock_inventory();
 IF account IS NOT NULL THEN
   SELECT phone_key INTO STRICT fingerprint FROM customers WHERE id=account FOR UPDATE;
 END IF;
 IF discounted THEN
   IF welcome_status(account,contact) IS DISTINCT FROM 'eligible' THEN
     RAISE EXCEPTION 'welcome unavailable';
   END IF;
   purchase_id:=request_card_order(window_id,basket,contact,subtotal,expected);
 ELSE
   purchase_id:=request_order(window_id,basket,contact,expected);
 END IF;
 IF account IS NOT NULL THEN
   INSERT INTO customer_orders VALUES(purchase_id,account,fingerprint);
 END IF;
 RETURN purchase_id;
END $$;

-- A verified mailbox AND the private receipt are required to import a guest order.
CREATE FUNCTION claim_receipts(account uuid,receipts uuid[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,bakery,pg_temp AS $$
 INSERT INTO customer_orders(purchase,customer,phone_key)
 SELECT o.id,c.id,c.phone_key FROM orders o JOIN customers c ON c.email=lower(o.email)
 WHERE c.id=account AND o.id=ANY(receipts) AND (o.intent IS NOT NULL OR o.paid_at IS NOT NULL)
 ON CONFLICT DO NOTHING
$$;
REVOKE ALL ON FUNCTION welcome_status(uuid,text),profile_order(uuid,uuid,jsonb,text,integer,integer,boolean),claim_receipts(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION welcome_status(uuid,text),profile_order(uuid,uuid,jsonb,text,integer,integer,boolean),claim_receipts(uuid,uuid[]) TO bakery_storefront;
