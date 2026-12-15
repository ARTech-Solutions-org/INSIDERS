# INSIDERS on Hostinger

Use a separate staging deployment and isolated Neon database, R2 bucket and Firebase project. The existing Vercel reminder workflow also updates event statuses, so pointing staging at the production database would create two writers even if staging reminders are disabled. Prepare and verify staging before any production deploy, DNS update or scheduler switch.

## Build and web app settings

Use Node.js 22 at version 22.12 or newer, and pnpm 9.15.0 from the root package manifest. Run `pnpm install --frozen-lockfile` at the workspace root. The API bundle still needs installed dependencies, including the AWS and Firebase SDKs. Keep the workspace lockfile, shared packages and referenced assets available to the build.

| App | Framework preset | Build command from workspace root | Output or entry file |
| --- | --- | --- | --- |
| Admin | Vite | `pnpm --filter @workspace/admin-app run build` | `artifacts/admin-app/dist/public` |
| Ushers | Vite | `pnpm --filter @workspace/ushers-app run build` | `artifacts/ushers-app/dist/public` |
| API | Express or Other | `pnpm --filter @workspace/api-server run build` | Entry `artifacts/api-server/dist/index.mjs` |

These paths assume hPanel uses the repository root for each site. If the account supports selecting each app folder while installing the full workspace, use `pnpm run build` from that folder and paths relative to it. Confirm the actual deployed paths from hPanel before scheduling jobs. Select one canonical HTTPS host per app and confirm the managed runtime supplies the expected listener port. For direct Node operation from the workspace root, use `pnpm --filter @workspace/api-server run start:hostinger`. [Node.js web apps](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) · [Monorepos](https://www.hostinger.com/support/how-to-deploy-monorepos-with-npm-yarn-or-pnpm-on-hostinger/)

For separately uploaded static sites, place each frontend's `dist/public` contents and [the SPA rewrite file](.htaccess) in that site's document root. For managed Vite deployments, test the generated routing first and preserve Hostinger's routing directives when applying any additional rewrite. Refresh a nested route and verify real assets, a missing asset, `/sw.js` and `/manifest.json`. The Ushers PWA expects to live at the root of its own HTTPS origin. [Hostinger .htaccess](https://www.hostinger.com/support/1583307-how-to-create-an-htaccess-file-at-hostinger/)

## Environment and sessions

- Use the [API runtime template](../../artifacts/api-server/.env.hostinger.example), [Admin build template](../../artifacts/admin-app/.env.hostinger.example) and [Ushers build template](../../artifacts/ushers-app/.env.hostinger.example). Set private values in hPanel or a private runtime environment file. Vite embeds its variables in browser assets.
- Set `VITE_API_URL` to the HTTPS API origin without a trailing slash. Set `CORS_ORIGINS` to the two exact frontend origins and `CORS_ORIGIN_ADMIN` to the Admin origin for invitation links.
- Use sibling HTTPS subdomains under the same registrable domain for each environment. The API issues a host-only, `SameSite=Strict` session cookie. Separate temporary domains can break login, API calls and EventSource authentication even with matching CORS. Verify login and an authenticated SSE request from both frontends.
- Verify the login rate limiter sees individual client IPs through Hostinger's proxy. Set `TRUST_PROXY_HOPS` only after confirming the trusted path and that incoming clients cannot forge the forwarded IP.
- Verify uploads and downloads against the staging R2 bucket, Firebase web push with the staging VAPID key, and LocationIQ if enabled. `GET /api/healthz` checks process liveness only.

## Realtime and scheduled jobs

In managed hosting, requests have a 120-second limit. The template ends SSE connections after 90 seconds and sends a heartbeat every 15 seconds. The browser reconnects and refreshes data after reopening. The template also enables a 30-second refresh of active realtime queries because broadcasts are local to one API process and there is no event replay. On staging, verify that events and heartbeats arrive promptly through the proxy and CDN and refreshes still work across reconnects. If buffering prevents prompt events, use the polling refresh or validate SSE on a VPS with proxy buffering disabled. [Managed runtime limits](https://www.hostinger.com/support/hostinger-node-js-limits-for-web-and-cloud-plans/)

With `CRON_MODE=external`, schedule these two jobs in hPanel. Node.js cron runs in UTC, does not inherit site environment variables, and has a 30-minute job limit and a 255-character command limit. Verify the exact command and path length in the client's dashboard. [Hostinger Node.js cron](https://www.hostinger.com/support/how-to-run-cron-jobs-for-node-js-websites-at-hostinger/)

| Schedule (UTC) | Command after the Node 22 executable |
| --- | --- |
| `*/5 * * * *` | `--env-file=<private-env-path> <deployed-api-dir>/dist/index.mjs --complete-expired-events` |
| `*/3 * * * *` | `--env-file=<private-env-path> <deployed-api-dir>/scripts/send-reminders.mjs` |

Use hPanel's documented `hbuilds/config/.env` path and the API path beneath `hbuilds/current/nodejs`, as confirmed in File Manager. Set `REMINDER_API_ORIGIN` and `REMINDER_SECRET` in the private cron environment. Keep a single reminder scheduler per database. Failed FCM deliveries stay eligible for retry in Hostinger mode. Partial device delivery or failure after sending and before recording can produce duplicate push notifications. Failed rating recalculations after event completion are logged for follow-up.

## GitHub, manual upload and cutover

- The [verification workflow](../../.github/workflows/verify-hostinger.yml) runs on PRs or manual dispatch. It installs from the lockfile, builds all three apps, checks the API locally, and builds the Vercel API bundle. It requires no production secrets and has no deployment step.
- If delegated access blocks GitHub deployment, the account owner can authorize the private repository for Hostinger, or you can use an approved source ZIP for the Node.js Web App. Build static uploads locally or in CI with the intended environment. For source ZIPs, package a reviewed revision with the workspace files. Exclude real environment files, credential JSON, Git metadata, local dependencies and scratch files.
- After staging verification and explicit production approval, coordinate DNS and scheduler changes as one cutover. Stop the old production reminder scheduler before the new scheduler writes to the same database. Keep the previous Vercel deployment available for rollback and switch scheduler ownership back if rolling back. Verify the database schema, API and site origins, and reminder target before each switch. [Hostinger deployment modes](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/)
