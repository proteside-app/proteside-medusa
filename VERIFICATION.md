# Verification: Proteside for Medusa

## 1.0.3 (2026-12-30)

Medusa 2.25.8 (admin on React 19.3), official starter `medusajs/dtc-starter` with Next.js 16.5 in a production
build and its default environment variables, mock of the Proteside API, real shield.js (SDK 1.2.1).

| Check | Result |
| --- | --- |
| `npm test` | 51/51 pass, including the storefront component (both variables, warnings) |
| Component from 1.0.2 on this starter | script not printed (the bug fixed here) |
| Component from 1.0.3 on this starter | bootstrapper in the HTML; product and cart do not load the SDK; cart to checkout loads it in the same document (`initialized`, `rulesApplied`) |
| Admin: save a key, status, plan name | Active, "Business 100K" |
| README recorded by npm (publish to a local registry) | 1.0.2: `README.pt-BR.md`; 1.0.3: `README.md` |

Next.js 16.5 also places its own scripts first (17 before the bootstrapper), so the installation order warning
described below still applies.

## 1.0.0

Date: 2026-11-15. Environment: macOS, Node.js 22.23.4, PostgreSQL 17.12 (local, temporary),
Medusa 2.22.7 (`create-medusa-app@2.22.7` with demo data), official storefront
`medusajs/nextjs-starter-medusa` (Next.js 15.3.9, React 19.0.5) in a production build (`next build` +
`next start`). The Proteside API used by the Medusa server was a local mock (status + config); the
browser loaded the real `https://cdn.proteside.com/v1/shield.js` (SDK 1.2.1) with a test key that does
not exist in Proteside.

## Automated checks

| Check | Result |
| --- | --- |
| `npm test` (node --test: snippet, loader in a simulated browser, pages, entitlement, settings) | 47/47 pass |
| `tsc --noEmit` (server code) and admin `tsconfig` | no errors |
| `medusa plugin:build` | backend and admin extensions built |
| `medusa plugin:db:generate` | migration `Migration20261115185638` (table `proteside_setting`) |
| `medusa build` of the store with the plugin | backend and admin built; the admin bundle contains the plugin page |
| Bundled bootstrapper | byte-identical to `proteside-sdk` 1.1.3, CSP hash `sha256-t2ypUgwBPt6N82k2gXq5D5ZHIdxOXxhj6ZISJatVbg8=` |

## End-to-end (real Medusa + real starter)

| Scenario | Result |
| --- | --- |
| Install with `medusa plugin:publish` / `plugin:add`, `db:migrate` | table created, plugin loaded |
| `GET /store/proteside/snippet` without key configured | `{"enabled":false,"reason":"no_key"}`, `Cache-Control: public, max-age=60, stale-while-revalidate=300` |
| Same route without publishable key / admin route without session | 400 / 401 |
| Admin: invalid key (`pk_live_123`) | inline error and toast, nothing saved |
| Admin: valid key | status **Active**, plan, 1 inline rule and 1 GTM container, CSP hash, patterns; mock received `/status?…&platform=medusa&version=1.0.0` and `/config` with `User-Agent: Proteside-Medusa/1.0.0; http://localhost:8000` |
| Mock answers `suspended` → **Check status** | storefront payload `enabled:false, reason:not_entitled` |
| Mock answers 503 | status stays Active with "could not be reached (HTTP 503)", rules kept, payload still enabled (48-hour tolerance) |
| Scheduled job run through `medusa exec` with a due check | called `/status` + `/config`, logged `[proteside] status active`, state saved |
| Admin in pt-BR (profile language) | whole page translated, pt-BR date format; menu item **Proteside** under Settings |
| Home `/dk` (not selected) | bootstrapper ran with inline rules, `shield.js` not inserted |
| Product → **Add to cart** → cart (client-side navigation) | same document, `shield.js` not inserted |
| Cart → **Go to checkout** (client-side navigation) | `shield.js` inserted once with `data-key`/`data-api`; `Proteside.getStatus()`: `initialized:true`, `rulesApplied:true`, `version:1.2.1`, `installationOrderValid:false` |
| Checkout → cart → browser Back | no `pageChanged` on the cart, `pageChanged('/dk/checkout')` on return |
| Address → delivery → manual payment → **Place order** | redirected to `/dk/order/<id>/confirmed` in the same document; `pageChanged` called for it |
| Direct load of `/dk/checkout` with a cart | bootstrapper from the HTML, `shield.js` inserted at once; SHA-256 of the script text in the browser equals the hash in the admin |
| Browser console | no hydration error; 401s come from the SDK rejecting the test key |

### Installation order on Next.js (measured)

With the inline script first in `<head>`, React 19 still renders the 16 `async` Next.js chunk scripts
above it, so `__PROTE_BOOT_SCRIPTS__` is 16 to 18 and the SDK reports `INSTALLATION_ORDER_WARNING`.
`next/script strategy="beforeInteractive"` renders the inline body in the same place (measured: same
order). A probe in the same script recorded `typeof webpackChunk_N_E === "undefined"` and no
`__next_f` on cold and warm cache: no Next.js code had run when the bootstrapper ran. A literal
`<script async src=shield.js>` would be hoisted above the bootstrapper, which is why the loader inserts
shield.js at runtime.

## Not tested

- A real Proteside key against the production API (the server-side calls were checked against a mock
  with the same contract as `/api/sdk/status` and `/api/sdk/config`).
- Medusa versions other than 2.22.7; Redis-backed job runner and worker mode (`MEDUSA_WORKER_MODE`).
- Storefronts other than the Next.js starter (Remix, Astro, custom). Only the generic route is documented.
- A storefront with a Content-Security-Policy (hash and nonce paths documented, not exercised).
- The RBAC module (the admin page declares no permission).
- Publishing to npm or listing in the Medusa integrations directory.

## Known limitation

When a Next.js page answers 404 through `notFound()` (starter checkout without a cart), the `<head>` is
rendered in the browser from the RSC payload and the inline script does not run on that page. No
payment happens there.

## Next steps

1. Test with a real `pk_live_` key on a staging store.
2. Decide the npm package name/scope and publish (`npm publish --access public`).
3. Submit to the Medusa integrations directory.
4. Add Medusa to the platforms page of the Proteside docs.
