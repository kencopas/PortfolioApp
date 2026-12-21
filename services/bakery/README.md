# Velvet Paw Bakery review

This is an isolated local test system. It does not change the home server. The public Next.js process, private kitchen process and reconciliation worker share a dedicated PostgreSQL 16 database through separate logins. The kitchen uses a local staff code, an eight-hour session and same-origin POST checks. It listens on IPv4 loopback by default. Never proxy this preview dashboard through public Nginx.

## Start or restart the preview

From `services/bakery`, with Docker running, Node 20.20+ and OpenSSL available, run `npm ci` on first install. Create the ignored `.env.local` with these lines if missing.

```dotenv
BAKERY_ORIGIN=http://localhost:3001
STRIPE_TEST_SECRET_KEY=
STRIPE_TEST_WEBHOOK_SECRET=
```

Run `sh preview.sh`. Keep the terminal running. Use the exact hostnames below.

For phone testing on trusted Wi-Fi, start with `KITCHEN_LAN_IP="$(ipconfig getifaddr en0)" sh preview.sh` on a Mac with Wi-Fi on en0. Open the printed kitchen URL on the same network. This adds a listener on the specified private IPv4 address only. HTTP sends the staff code and session without encryption. Restart without the variable to return to local-only access.

- [Storefront](http://localhost:3001/#menu) uses the local simulator when no Stripe key is set. Use an example email. The default menu sorts each product by its earliest eligible Tampa pickup. Filter by season or pickup day, or use Calendar to see stock, batch sizes and gaps across the week. Select a colored cell for exact pickup windows and pack sizes. The first item sets the basket window. The first menu interaction asks how to order. Switch between Off the shelf and Full batches to filter pickup dates and quantities. The tab remembers your choice and keeps your basket. Use + and − in the basket to adjust it. Orders over six batches require coordination with Taylor. Cancel and retry to see stock released.
- [Kitchen](http://127.0.0.1:8083/) uses the code in `.env.staff-code`. Open Orders to find a payment. A paid order for already baked goods can go straight to ready and collected. Email previews show the local confirmation outbox. No customer email is sent.
- On Today or Batches, open **I'm baking something!** and enter the full batch size. Use **Already sold** for sales outside the website. For example, 12 cookies with 6 already sold leaves 6 available for eligible pickups. Leave the field blank for zero. When marking the batch baked, enter the full usable yield, including sold portions.
- Choose Plan a pickup and select a fresh-pack cell for a six-pack of cookies. Authorize the hold, accept in Orders, then refresh Batches after payment confirms. A new confirmed batch of twelve should have six available. Record the actual yield and bake time with a sell-by time after pickup. For a low yield, check the shortfall in Today.
- In the kitchen, choose Menu and tap a treat to edit its prices in dollars (for example, 3.25). Enter the total for each pack. The database stores exact cents. You can also set the smallest fresh order, batch size, lead time, ingredients, allergens, photo and seasonal dates. Pickups controls pickup windows and capacity. Reload the storefront after editing staff data. Existing order prices are frozen.
- Recording a full refund is an inventory decision only. Perform any Stripe sandbox refund separately first. Collected goods cannot be returned to stock. The original bake survives a refund.

Test data includes ten days of 4–6 pm Eastern slots, six available portions per flavor today, scheduled bakes three days ahead and sample fresh minimums of six pieces or half a loaf. Re-running the script fills in missing dates and keeps existing orders. All seasons are enabled for review. Illustrations, unverified allergen details and test capacities must be replaced or reviewed before launch.

Stop the processes with Ctrl+C. The database persists. To stop just its container after stopping the processes, run

```sh
docker compose --env-file .env.preview -p velvet-paw-preview -f db/compose.yaml -f db/preview.yaml down
```

Keep `.env.preview` and the local volume together. The database port is bound to 127.0.0.1:55483. The root Makefile does not launch this preview. A standalone storefront without database settings shows a read-only menu.

## Order approval

Open **Ordering** on Today or Orders. Manual is the default. Automatic accepts orders below the large-order threshold (24 portions by default) only when every allocation comes from baked stock. Fresh packs, upcoming bakes, mixed baskets and large orders require Taylor’s approval. Paused blocks new checkout requests. Existing requests keep the rules in effect when their inventory was reserved.

- **Accept** queues capture of the exact authorized total. Wait for **To pack** before packing. Refresh Orders for the latest settlement status.
- **Decline** queues cancellation. Reserved stock and capacity return once cancellation is verified.
- **Propose change** accepts an explanation and optionally a different pickup. The proposed slot replaces the original reservation and must fit the same inventory. The customer approves and pays or declines on the private order page. The proposal cannot extend the deadline. Changes to items, quantities or price require declining and requesting a new order.
- **Expiry** applies to both Taylor and customer review. The first deadline wins among 48 hours after authorization, 24 hours before pickup and five minutes before the Stripe hold expires. Orders placed within 24 hours of pickup use a two-hour pickup cutoff instead. Inside those final two hours only automatic acceptance is available. The worker queues an automatic decline alert at expiry even if cancellation needs retries.

## Guest order history

My Orders at `/orders` groups submitted orders into active and past pickups. Each private order ID is saved in browser storage, including the previous last-order link. Checkout attempts without a submitted hold or completed payment are excluded. The site checks status using only those IDs and never searches by email. Treat confirmation links as private because they also allow guests to respond to proposals and check in. Anyone sharing a browser profile can see saved orders. Clearing site data removes these links from that browser. Open a saved confirmation link to add it back on any device.

## Web Push

The first time the menu scrolls into view on iPhone or Android, the storefront shows Home Screen instructions for that device. It remembers the tip in local storage under `vp-install-tip-seen`. Use a fresh browser profile to retest. Installed apps, desktop browsers and checkout returns skip it. The ordering choice remains a separate prompt on menu interaction.

The preview generates one VAPID key pair in the ignored `.env.preview`. Keep the pair stable. Only the worker needs the private key. Customers enable alerts per order from the confirmation page. Kitchen staff enable new-order alerts on Today or Orders. Turn them off on the same device before sharing it. Alerts are optional and best effort. The order page refreshes while open and the same browser can reopen its last submitted order from the menu.

Use localhost for browser tests. Plain HTTP on a LAN IP cannot register a service worker. To test the kitchen on a phone, supply a certificate trusted by that phone with the Mac’s LAN IP in the certificate’s subject alternative names. Store both files outside the repository. Start the preview with the following environment variables.

```sh
KITCHEN_LAN_IP="$(ipconfig getifaddr en0)" KITCHEN_TLS_CERT=/path/to/cert.pem KITCHEN_TLS_KEY=/path/to/key.pem sh preview.sh
```

Open the printed HTTPS URL. On iOS 16.4 or later, add the site to the Home Screen, launch it there and tap the notification button. The customer storefront remains local-only in this preview. It needs its own HTTPS origin and matching BAKERY_ORIGIN for testing on a phone. Never expose the kitchen through public ingress.

## Pickup and arrival

Orders are pickup only unless arranged separately with Taylor. The storefront, checkout and order status page share the address in `app/location.mjs`. For paid and ready orders, the worker queues one reminder per subscribed device during the 30 minutes before pickup and one at the start of the window. The first opens arrival instructions. The second offers **I'm here**. A normal tap opens the same instructions without reporting an arrival. If notification actions are unavailable, use the check-in button on the order page.

Gate check-in opens 30 minutes before pickup and closes at the end of the pickup window. It alerts subscribed kitchen devices and appears on Today and Orders. Check-in never marks the order collected. If notifications are turned off, the order page and staff dashboard still work. Customers can call Taylor if check-in fails.

## Production

See the [production runbook](../../docs/home-server.md#bakery-production-on-2026-12-20-utc). Explicit live mode requires the production origin and a separate live key. Sandbox mode remains the default. The database owns pricing, availability and order approval policy. Only Taylor’s acceptance or customer approval of Taylor’s proposal initiates payment in Manual mode. A signed Stripe event or reconciliation verifies the authorization. Do not run launch-prices.sql against an existing shop.

## Deployment checks for sandbox orders

- Run `npm ci`, the database migrations through `015_profiles.sql` on a dedicated PostgreSQL 16 instance and `npm run build`. Keep synthetic preview fixtures out of deployed data.
- Supply the storefront with DB_storefront, DB_payments, BAKERY_ORIGIN (exact HTTPS origin without trailing slash), VAPID_PUBLIC_KEY, STRIPE_TEST_SECRET_KEY and STRIPE_TEST_WEBHOOK_SECRET. Never include live credentials in a test deployment. Only keys beginning with `sk_test_` are accepted. The older STRIPE_SECRET_KEY name works for sandbox values only.
- From the same source revision, supervise `npm run worker` with DB_payments, STRIPE_TEST_SECRET_KEY and both VAPID keys. Separately supervise `npm run kitchen` with DB_operations, STAFF_CODE and VAPID_PUBLIC_KEY on a private host. Configure trusted HTTPS for mobile access. The root bakery image runs only the storefront. The kitchen and worker commands require the bakery package and installed dependencies on their host.
- Verify HTTPS push on a real subscribed device, webhook delivery and both arrival actions. Review the pickup address, menu prices, ingredients, allergens and schedule with Taylor before opening ordering. Email previews are local only.

## Stripe sandbox

Set STRIPE_TEST_SECRET_KEY to the sandbox secret in the bakery’s `.env.local` and restart all preview processes after changing keys. Hosted Checkout requires no publishable key or portfolio frontend credentials. For local webhook delivery, configure the Stripe CLI in the matching sandbox and run

```sh
stripe listen --events checkout.session.completed,checkout.session.expired --forward-to localhost:3001/api/webhook
```

Save the listener signing secret as STRIPE_TEST_WEBHOOK_SECRET and restart the preview. Test with card 4242 4242 4242 4242, a future expiry and a three-digit CVC. The order UUID identifies the Checkout Session request and serves as the private order-status link. Treat it as confidential. Checkout expires in about 30 minutes. The worker checks pending Checkout Sessions roughly every 30 seconds and runs review expiry and settlement every five seconds. Keep it running. Ambiguous sessions without a matching Stripe record stay held for manual investigation.

Run `npm test`, `sh db/test.sh` and `npm run build` for automated checks. See [database details](db/README.md). Before remote rollout, separate staging and production credentials, configure private staff access with HTTPS and per-user authorization, add real email delivery and operational monitoring, verify sandbox events end to end and review stock, capacity and pickup details with Taylor.

## Customer profiles

Profiles are opt-in per environment. Keep the flag off until SMS and email verification have passed a staging test. Run migration 015 before enabling the storefront. Configure Twilio Verify with six-digit SMS and email codes and a SendGrid transactional template and authenticated sender. Restrict Twilio geographic permissions to the US, enable provider fraud safeguards, set cost alerts, and use separate credentials on stage. The app accepts +1 numbers and checks provider approval for the exact channel and destination. The provider must enforce expiry and single use. Limits per destination are one send per minute, four per hour and five checks per ten minutes. The store caps sends at 60 per hour and 150 per 24 hours. Adjust after monitoring legitimate demand.

Keep settings in the private bakery env file. Only the storefront receives these values. Use a dedicated Twilio API key with verification permissions. SendGrid credentials belong in the Verify integration. Use a stable random PROFILE_SECRET generated with `openssl rand -hex 32`. Protect it with the database backups. Changing it invalidates sessions and affects comparisons to historic phone fingerprints. Plan a data migration before rotating it.

```dotenv
BAKERY_PROFILES=no
PROFILE_SECRET=
TWILIO_VERIFY_SID=
TWILIO_SID=
TWILIO_CLIENT_SECRET=
```

Set BAKERY_PROFILES=yes to enable. Verify both methods, wrong and expired codes, linking, logout, guest checkout, order visibility on a second browser, and a QR checkout in sandbox. Only use test destinations you control. A signed-in profile can link a new verified contact within ten minutes of authentication. Sessions last 30 days. Different profiles never automatically merge. Guest orders require a private receipt in the current browser plus a matching verified checkout email for import. Checkout still needs email for Stripe. Order notifications use the existing per-order browser controls.

A pending purchase reserves first-order eligibility. Unpaid cancelled and expired orders release it. A paid order remains disqualifying after refund. Checks cover profile, keyed phone fingerprint and matching order email. A new identity with unrelated contact details cannot be reliably matched. Profile deletion retains business records and the keyed anti-abuse fingerprint. With the flag off the previous QR behavior remains available. Avoid using that fallback after launch if promotional limits must remain in force.

Use [the verification email HTML](email/verification.html) in a SendGrid Dynamic Template code editor, subject **Your Velvet Paw Bakery sign-in code**. Publish the active version. Follow the [Verify email integration instructions](https://www.twilio.com/docs/verify/email) for the restricted SendGrid key and association with the Velvet Paw Bakery service. The storefront setting TWILIO_SID is the Standard API key SID (SK prefix), TWILIO_CLIENT_SECRET is its secret and TWILIO_VERIFY_SID identifies the Verify service (VA prefix). Do not use an account SID in place of the key.
