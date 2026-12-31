# Changelog

All notable changes to Proteside for Medusa. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.3] - 2026-12-30

**Action needed:** copy [`storefront/nextjs/proteside.tsx`](https://github.com/proteside-app/proteside-medusa/blob/main/storefront/nextjs/proteside.tsx) into your storefront again. The file lives in
your storefront, so updating the npm package alone does not change it.

### Fixed
- Storefront component: it now also reads `NEXT_PUBLIC_MEDUSA_BACKEND_URL`, the variable used by the
  current official starter. With only `MEDUSA_BACKEND_URL` supported, the script was silently not printed
  on that starter and the checkout was not protected.
- npm and the Medusa integrations directory showed the Portuguese README. The translations moved to
  `docs/`, so the package has a single README (English).
- Admin: the plan is shown with its commercial name (Store, Business 100K) instead of the internal id.

### Added
- Storefront component: a `[proteside]` warning in the storefront's server log when a variable is missing
  or the Medusa server does not answer.
- Tested with Medusa 2.25.8 (admin on React 19) and the official starter on Next.js 16.5.

## [1.0.2] - 2026-12-11

### Changed
- READMEs (en, pt-BR, es): video on how the Pix QR code scam on an online store works (in Portuguese).
  No code change.

## [1.0.1] - 2026-11-15

### Fixed
- Spanish admin: the Proteside dashboard menu is named **Ajustes → Páginas y Dominios** (it said
  "Configuración"), in the SDK key help and in the invalid-key notice.
- README.es: Medusa admin menu **Configuraciones → Proteside** and Proteside dashboard menus **Ajustes → …**.

## [1.0.0] - 2026-11-15

First release, for Medusa 2.22.

### Added
- Medusa module `proteside` with one settings row (SDK key, storefront URL, pages, custom patterns,
  release channel, calibration, re-check interval, inline rules) and the cached entitlement state.
- Admin page under **Settings → Proteside** (en, pt-BR, es): connection status, activation, pages,
  options, storefront setup and diagnostics (decision, channel in use, shield.js URL, bootstrapper
  version, inline rules, CSP hash, path patterns, next check).
- `GET /admin/proteside`, `POST /admin/proteside` (save; re-checks when there is a key) and
  `POST /admin/proteside/check`.
- `GET /store/proteside/snippet`: the inline script for the storefront, built from the cached state.
  Never calls Proteside.
- Scheduled job `proteside-revalidate` (hourly; checks when the 6/12/24-hour interval has elapsed).
- Entitlement table: only HTTP 200/401 change the decision; the last active/grace answer is kept for
  48 hours while Proteside is unreachable; a store that was never validated does not load the
  protection.
- Bundled bootstrapper 1.1.3 with readable sources and reproducible build steps.
- Inline script = bootstrapper (+ optional `window.__PROTE_INLINE__`) + page loader. The loader inserts
  `shield.js` only on the selected pages and follows client-side route changes
  (`history.pushState`/`replaceState`/`popstate`), calling `Proteside.pageChanged()` between selected
  pages.
- Next.js storefront component `storefront/nextjs/proteside.tsx` (`<ProtesideScript />`).
