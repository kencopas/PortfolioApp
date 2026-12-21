# Home server runbook

The bakery preview can optionally bind the kitchen to a private Wi-Fi address on port 8083 via `KITCHEN_LAN_IP`. For mobile Web Push, set both `KITCHEN_TLS_CERT` and `KITCHEN_TLS_KEY` to use a device-trusted certificate on that listener. The worker must run for review deadlines, payment settlement and push delivery. This is for local testing only. Keep it out of public routing and server deployments. See the [bakery preview instructions](../services/bakery/README.md).

The root Compose bakery service ships the storefront alone. Before enabling sandbox orders on a host, provision the dedicated bakery database, apply migrations through `015_profiles.sql`, and run the private kitchen and reconciliation worker from the matching source revision. Follow the [sandbox deployment checks](../services/bakery/README.md#deployment-checks-for-sandbox-orders). Never run the fixture loader against deployed data.

## Bakery production on 2026-12-20 UTC

The public [storefront](https://velvetpawbakery.com/) is on release `b2b4452d33e8` in the existing `portfolioapp-prod` project. The original portfolio, backend and Nginx containers stayed on `148fcd3`. The [private kitchen](https://kencopas-home.tailafadde.ts.net:8443/) uses Tailscale Serve HTTPS to loopback port 18443 only. Its staff code is in the operator's ignored local `services/bakery/.env.prod.staff-code`. Never share that code in logs or version control.

Check that `http://velvetpawbakery.com/orders?x=1` returns 308 to the same path and query over HTTPS and that HTTPS returns 200. Preserve the original scheme in `X-Forwarded-Proto`. Serving the menu over HTTP causes checkout to reject the browser origin with 403 before Stripe is contacted. Keep the HTTPS origin check in place.

Production uses [the versioned overlay](../infra/compose/bakery.prod.yml) and the existing private mode-600 `~/velvet-paw-prod/.env`. The old server overlay and RELEASE variable are ignored by these targets. It has independent DB credentials, VAPID keys, staff code and Stripe endpoint. Only production enables `BAKERY_STRIPE_MODE=live`. The checkout and worker require the production origin and `STRIPE_LIVE_SECRET_KEY`. The storefront verifies `STRIPE_LIVE_WEBHOOK_SECRET` for the live Checkout completed and expired events sent to `https://velvetpawbakery.com/api/webhook`. The private kitchen receives no Stripe secret. Keep live credentials out of build contexts and staging.

At launch the database was migrated through 013, initialized with [reviewed prices](../services/bakery/db/launch-prices.sql) and nine pickup slots for Dec 20–28, 2026 from 4–6 PM Eastern. No orders or stock were transferred. New requests started in Manual mode. Use the kitchen to maintain future availability, prices and stock. Do not rerun launch initialization or preview fixtures. Backup dumps are in `portfolioapp-prod_bakery_backups`, including a launch dump and rotating daily dumps. Protect `portfolioapp-prod_bakery_data` and arrange off-host copies. Email is preview-only.

### Production releases

Run `make build-push` then `make deploy-prod` from the same clean checkout of the pushed main commit with the local image settings configured. The first command publishes the storefront, operations and migrations to the bakery repository as `<tag>`, `<tag>-ops` and `<tag>-migrations` along with the portfolio images. The tag is the local short Git commit. Use the same registry settings on both machines.

The server fast-forwards main and reads both production env files. Keep the existing bakery credentials, volumes and GHCR pull access. Resolve any checkout collisions manually without removing server files. Deployment pulls the images, saves and checks a bakery dump, applies pending numbered migrations before switching application containers, and reloads Nginx. The migration image excludes fixtures and launch data. Check both HTTPS sites, worker status and the QR discount. If the rollout fails after migration, inspect service status and choose a schema-compatible rollback.

For a bakery-only update after publishing, use `make deploy-bakery-prod`. To roll back to an already published compatible set, use `make deploy-bakery-prod TAG=<previous-tag>`. This requires all three registry images. Preserve the original server overlay, local images and release directory for recovery across the first upgrade. Never delete database volumes or use a bare production deploy with orphan removal.

## Bakery staging on 2026-12-20 UTC

The existing `portfolioapp-stage` project uses [the stage overlay](../infra/compose/bakery.stage.yml). The home server has its own copy in `~/velvet-paw-stage/stage.yml` and a mode-600 `.env` alongside it. Keep these outside the shared checkout. The overlay uses Compose's `!override` and `!reset` tags. Server Compose v5.3.1 was verified. The stage checkout and portfolio images were at `148fcd3`, with independently built bakery release `e8645d2b2777`. Production stayed on its existing images.

- [Stage storefront](https://kencopas-home.tailafadde.ts.net:8082/) uses Tailscale Serve to reach Nginx on loopback port 18082, container port 81. [Stage kitchen](https://kencopas-home.tailafadde.ts.net:8083/) goes directly to loopback port 18083. Both are tailnet-only. Check `tailscale serve status` and test both HTTPS URLs with certificate verification. The portfolio still uses Tailscale HTTP port 8081. Never enable Funnel for the kitchen.
- The kitchen validates the external host and origin and uses a Secure staff cookie. The local staff code is in the ignored `services/bakery/.env.stage.staff-code`. Keep it private. Staff share a code on stage. Verify staff-only ACLs and individual access before a public rollout.
- The storefront, worker and kitchen have separate environment scopes. Private PostgreSQL uses the `portfolioapp-stage_data` volume. Bootstrap the role logins separately from migrations. Preserve the generated credentials and VAPID pair. The backup container makes a daily custom-format dump in `portfolioapp-stage_backups` with about 14 days of retention. This is same-host recovery only. Test a restore and arrange off-host backups before production.
- Stripe CLI forwards signed sandbox Checkout events to the internal bakery endpoint. Production has its own endpoint, signing secret and explicit live-mode switch. Keep the CLI off production. Email remains preview-only.
- New staging data included menu settings, prices and upcoming pickup windows only. Never import preview fixtures, customer records or subscriptions. The initial smoke test expired a sandbox session without submitting payment.

### Redeploying stage

Use this workspace's updated `make deploy-stage`. An older wrapper or bare `ENV=stage make deploy` without the overlay can **remove private services** through `--remove-orphans`. The stage wrapper reads the overlay when present. The portfolio tag defaults to local HEAD. Set `STAGE_TAG` to a verified, published portfolio tag when deploying bakery changes independently. Run `make -n deploy-stage STAGE_TAG=148fcd3` before the actual command and recheck the tag and main branch for each release. The stage wrapper fast-forwards main only.

The overlay pins the bakery images via `RELEASE`. A root build-push alone does not advance that pin. For a bakery change, package the reviewed bakery sources, including numbered migrations and `db/migrate.sh`, without env files, node_modules, build caches or fixtures. Stage them in a new `~/velvet-paw-stage/releases/<release>` directory. The initial tag used the first 12 hex digits of the source archive SHA-256. From that release directory on the server, build both targets before changing the pin.

```sh
docker build -t "velvet-stage-web:$release" .
docker build --target operations -t "velvet-stage-ops:$release" .
docker run --rm "velvet-stage-ops:$release" node --check admin/server.mjs
docker run --rm "velvet-stage-ops:$release" node --check reconcile.mjs
```

Update the server overlay copy if necessary and change only `RELEASE` in its private env file. Use the stage wrapper. After a storefront recreation, verify `docker exec nginx-stage nginx -t` and reload with `docker exec nginx-stage nginx -s reload` to refresh upstream addresses. Verify both migrations exited 0 and all long-running services are stable, including the worker and event listener. To roll back a compatible release, restore the previous pin and repeat the stage deploy. Never remove database volumes to roll back.

### Database preflight for stage and production

Check the storefront, payments and kitchen database connections over the Compose network using their configured roles. A local socket check alone does not test network authentication. Verify a fresh backup before migration. The QR discount requires migration `015_profiles.sql`. After promotion, check that the business card link shows 10% off and that the basket and Stripe Checkout totals agree.

## Weekly Mac recovery copy

On 2026-12-21 UTC the Mac login LaunchAgent `local.portfolio.weekly` ran successfully. Run `bash infra/mac-backup/install.sh` on this Mac to install or update the job. Requires SSH alias home-server, Docker permission there, a logged-in Mac user, Swift for installation and access to the login Keychain. The agent wakes on login and daily at 03:00 local time, skips after the first success since Sunday 03:00 and retries missed weeks on the next check. Check `~/Library/Application Support/PortfolioBackups/job.log`, last-success and free space periodically. No automatic pruning or external alerts. Failure of any required service can block a snapshot. Existing snapshots are preserved.

The private snapshots directory holds timestamped .tgz.gcm files. Each contains logical dumps and cluster roles for the bakery and platform databases on prod and stage, the four corresponding private env files, stage overlay, District Schemin source and data, server Git revision and running image names. Separate database dumps and file copies are not a simultaneous snapshot. This does not back up the whole host, provider accounts, SSH keys, Docker images or unrelated applications. Keep the Mac login Keychain recoverable separately. Losing its PortfolioApp.weekly.v1 key makes the archives unreadable. The installed archive binary is retained on updates to preserve key access. Never commit archives, keys or decrypted material.

With Docker running, use `bash infra/mac-backup/verify.sh snapshots/<timestamp>.tgz.gcm` from the repo root. It authenticates and checks the archive, then restores each database in a disposable, network-isolated PostgreSQL 16 container in memory. The test assigns role membership grants to the restore administrator because the original bootstrap administrator has a different name. The source roles file stays intact. First restore drill verified 14 tables per bakery DB and 4 per platform DB. Repeat after schema or host changes.

For controlled recovery, work from an isolated trusted machine, verify first, then use the installed `./archive open < snapshots/<timestamp>.tgz.gcm` from the backup directory piped directly to tar in a private empty directory. Keep ownership, role grants and passwords consistent with the env files. Review the restore script, adjust bootstrap roles for the target cluster, restore into empty databases and validate application logins, order counts, pending payment state and migration versions before switching traffic. Never automatically restore into production. Coordinate any missing Stripe transactions before restarting settlement.

## Customer profiles rollout

The [bakery activation checklist](../services/bakery/README.md#customer-profiles) covers migration 015, Twilio Verify, SendGrid and the five private storefront settings. Use the private bakery env files, never the shared platform env. Stage uses its own server overlay copy. Compare and update it before testing. Keep production disabled until both delivery channels pass. For an outage after activation, preserve the flag and secret so profile checks remain enforced. Guest purchases do not require verification. Roll back only to a compatible image and verify discount behavior after rollback.
