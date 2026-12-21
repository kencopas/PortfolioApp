# Bakery database

The [review preview](../README.md) uses this schema in its own local database. The standalone commands below are for database development without an application.

## Run

From `services/bakery/db`, run `sh test.sh` with Docker Compose v2 and OpenSSL. It creates a disposable PostgreSQL 16 project, migrates it twice, tests the domain and races two sessions for one portion. One expected insufficient-stock error is printed. Cleanup removes only the test project's volume.

For a persistent local database in the same directory, use a dedicated shell and run

```sh
export BAKERY_DB_PASSWORD="$(openssl rand -hex 24)"
docker compose up -d --wait
docker compose exec -T -e PGUSER=bakery_owner -e PGDATABASE=bakery db sh /migrations/migrate.sh
docker compose exec db psql -U bakery_owner -d bakery
```

Use `docker compose down` to stop it. Keep the password stable when reusing the volume. PostgreSQL only initializes credentials once. There is no published port or connection to telemetry. This Compose project uses a local bootstrap owner. Never give the application that login.

Migrations run in filename order under one transaction lock. Append a new numbered SQL file for each change. Use separate PostgreSQL instances for each environment because the group roles are cluster-wide. Grant server-side application logins membership in the relevant NOLOGIN role. The storefront can read catalog, slots and availability and execute quote/request_order. Operations can read operational records, review requests and advance fulfillment, record yields and adjust stock. Operations can also edit the menu and calendar. The payments role attaches test sessions and resolves orders. Use the same transaction lock before editing inventory, calendar or pricing.

## Contract

All quantities count portions (including individual loaf slices). Prices are integer USD cents. The [design](../../../docs/velvet-paw-design.md) provides the initial 57 prices. Products start disabled. Review allergens, portion descriptions and season dates before enabling them. Set a costed fresh minimum and planned yield per flavor to accept fresh orders. Both are unset initially. The default lead time is 48 elapsed hours. Calendar ranges use Tampa dates and pickup windows use absolute timestamps.

Example for a configured slot in psql, with its UUID stored in the variable `slot`

```sql
SELECT * FROM bakery.availability WHERE slot=:'slot';
SELECT bakery.quote(:'slot', '{"brown-butter":{"portions":5,"fresh":false}}');
SELECT bakery.request_order(:'slot', '{"brown-butter":{"portions":5,"fresh":false}}',
                      'customer@example.com', 1550);
```

- Use one window per order and one explicit choice per flavor. Stock lines combine eligible batches by earliest sell-by and use the cheapest exact pack combination. Customer requests reserve whole batches only, up to six across all flavors. Individual quantities use existing stock. A slot budgets whole batches and order count. The current input limit is 500 portions per line.
- Quotes do not hold stock. The request rechecks eligibility and expected total in a short READ COMMITTED transaction. A single transaction-level advisory lock serializes writers across slots for this small bakery. Commit before contacting Stripe. Order lines preserve names, quantities and agreed totals.
- Pending orders hold stock until explicitly resolved. A request moves from checkout to review or capture only after authorization. The worker checks deadlines and reconciles uncertain payments before releasing anything. The payments role calls `bakery.resolve(order_id, outcome)` with paid, expired or cancelled. Only payment confirms the independent batch and exposes surplus. Repeating the current state is safe. Paid orders progress to ready and collected. Staff can record a completed full refund with an explicit restock decision.
- A customer-initiated bake initially covers only its own pickup window. Call `record_yield(batch_id, actual, baked_at)` once on confirmation of actual output. The database recalculates the sell-by time from the actual finish. Inspect `bakery.stock.shortfall` and ensure freshness through pickup. Call `adjust(batch_id, kind, portions, reason)` for walk_up or waste. Waste can create a shortage. Walk-up sales cannot consume reserved goods.
- Before public use, test real sandbox delivery, staff authorization, retry behavior and shortfall handling. The local fixtures are synthetic. No real pickup schedule or production secrets are included.

## Staff bakes

`schedule_batch(product_id, quantity, ready_at, sold)` creates shared stock without reserving production capacity in a customer pickup slot. Enter a future finish time in Tampa time. Each eligible pickup must start at or after that time and end by the estimated sell-by time. Scheduling works before pickup times are published.

The optional sold quantity records sales made outside the website. The three-argument function assumes zero. A presold adjustment reduces available stock both before and after baking. Enter the full usable yield when marking a bake complete.

The preview uses provisional quality estimates in `products.shelf_life_hours`. Review each recipe, packaging and storage conditions before selling. These estimates do not establish food safety.

| Hours after baking | Products |
| --- | --- |
| 24 | Blueberry muffins and both pound cakes. Also the default for new products. |
| 48 | Brownies, banana bread, iced gingerbread oatmeal cookies and both thumbprint cookies |
| 72 | Brown butter chocolate chip, Christmas sugar, gingerbread chocolate chip and pink blossom sugar cookies |
| 120 | Lemon lavender shortbread |

Changing the product setting affects future scheduling and actual bake confirmations. It does not rewrite saved sell-by times.
