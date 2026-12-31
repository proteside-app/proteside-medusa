# Proteside for Medusa

[Português (Brasil)](docs/README.pt-BR.md) · [Español](docs/README.es.md)

**Install:** `npm install @proteside/medusa`, or download the package attached to the [latest release](https://github.com/proteside-app/proteside-medusa/releases/latest). This repository is published by the Proteside team for download only; it does not accept contributions. Questions: [team@proteside.com](mailto:team@proteside.com).

Medusa plugin that loads the [Proteside](https://proteside.com) client-side protection on your
storefront's payment pages, using the public SDK key of your Proteside account. Proteside monitors the
checkout in the shopper's browser for e-skimming (Magecart), payment tampering (Pix, card, crypto),
malicious script injection, form hijacking and overlay fraud. It helps you meet PCI DSS 4.0
requirements 6.4.3 and 11.6.1; the plugin alone does not make a store compliant, which is assessed by
your acquirer or QSA.

How the Pix QR code scam on an online store works (video in Portuguese):

[![How the Pix QR code scam on an online store works](https://img.youtube.com/vi/nsJxGjpvqLo/hqdefault.jpg)](https://www.youtube.com/watch?v=nsJxGjpvqLo)

## How it works

Medusa is headless: the storefront is a separate app (Next.js in the official starter). The plugin has
two parts.

**In the Medusa server (this package)**

- An admin page under **Settings → Proteside** to paste the SDK key and choose the pages.
- A module that keeps the settings and the subscription status in your database. The status is
  checked with Proteside when you save, when you press **Check status** and by a scheduled job (every
  6, 12 or 24 hours). Never on a storefront request.
- A store route, `GET /store/proteside/snippet`, that returns the ready-made inline script.

**In the storefront (a few lines you add)**

- One inline `<script>`, printed as the first item of `<head>` of the root layout. It contains:
  1. the **bootstrapper** (bundled in the plugin, version in `bootstrapper/VERSION`), with your active
     blocking rules and allowed GTM containers when "Embed blocking rules" is on;
  2. a small **loader** that inserts `shield.js` (the SDK, asynchronous) only when the path matches the
     pages you selected, on the first load or after a client-side route change. Between selected pages
     it calls `Proteside.pageChanged(path)`.

The bootstrapper runs on every page that prints the tag. It only records and patches browser APIs; it
sends nothing and does not count page views. It has to be there from the first page because a Next.js
storefront reaches the checkout from the cart without loading a new document. Page views are counted
by the SDK, which only loads on the selected pages.

## Requirements

- Medusa **2.22** or newer (tested on 2.22.7 and 2.25.8) and Node.js 22.
- A storefront where you can edit the root `<head>`: the official Next.js starter (tested with Next.js
  15.3 and 16.5, React 19) or any other framework.
- A Proteside account. The SDK key is in the dashboard under **Settings → Pages and Domains**.

## Installation

### 1. Install the plugin in the Medusa server

```bash
npm install @proteside/medusa
```

In `medusa-config.ts`:

```ts
module.exports = defineConfig({
  // …
  plugins: [
    {
      resolve: "@proteside/medusa",
      options: {
        // optional: storefront URL sent to Proteside when the admin field is empty
        storefrontUrl: "https://shop.example.com",
      },
    },
  ],
})
```

Run the migration and restart Medusa:

```bash
npx medusa db:migrate
```

### 2. Activate it in the admin

Open **Settings → Proteside**, paste the SDK key (`pk_live_…`) and save. The status becomes **Active**
when the subscription is active. Check the storefront URL (sent to Proteside to match your store; by
default the first origin in `STORE_CORS`).

### 3. Add the script to the storefront

**Next.js starter (App Router).** Copy `storefront/nextjs/proteside.tsx` from this package into the
storefront (for example `src/lib/proteside.tsx`) and render it as the first child of `<head>` in
`src/app/layout.tsx`:

```tsx
import { ProtesideScript } from "@lib/proteside"

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" data-mode="light">
      <head>
        <ProtesideScript />
      </head>
      <body>
        <main className="relative">{props.children}</main>
      </body>
    </html>
  )
}
```

It uses the variables the starter already has: `NEXT_PUBLIC_MEDUSA_BACKEND_URL` (or `MEDUSA_BACKEND_URL`,
used by older starters) and `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`. If one is missing, or Medusa does not
answer, the script is not printed and a `[proteside]` warning appears in the storefront's server log.
Next.js keeps the script for 5 minutes. Use a plain `<script>` as in the component, not
`next/script`: the bootstrapper must run while the HTML is parsed.

**Other storefronts.** On the server, request:

```bash
curl -H "x-publishable-api-key: pk_…" https://medusa.example.com/store/proteside/snippet
```

When `enabled` is `true`, print `html` (or `script.js` inside a `<script>` with `script.attributes`) as
the first item of `<head>`, before any other script, including Google Tag Manager. Cache the answer
for a few minutes; do not call it from the browser on every page. When `enabled` is `false`, print
nothing (`reason` says why).

### 4. Verify

Open the checkout and run `Proteside.getStatus()` in the browser console. `initialized` must be `true`.

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| SDK key | empty | `pk_live_` or `pk_test_` + 32 hex characters. Public by design. Empty = disconnected. |
| Storefront URL | first `STORE_CORS` origin | Sent to Proteside as `site`. A different domain only shows a warning. |
| Pages | checkout, order confirmation | Also: cart, my account and login, store/product/category/collection pages, entire storefront. |
| Custom URL patterns | empty | One per line, starting with `/`; `*` matches anything. Example: `/*/promo/*`. |
| Embed blocking rules | on | Copies your active rules and allowed GTM containers into the bootstrapper. |
| Release channel | follow the dashboard | Or force `stable` / `latest`. |
| Re-check status every | 12 hours | 6, 12 or 24. |
| Calibration | empty | 10 to 120 s; only used when the remote configuration cannot be fetched. |

The built-in pages accept one optional first path segment (the country or locale prefix of the
starter, such as `/dk/checkout` or `/pt-br/checkout`). The admin lists the exact patterns under
Diagnostics.

## When the protection loads

| Last definitive answer from Proteside | Proteside now | Loads? |
| --- | --- | --- |
| active / grace | reachable | yes (grace shows a billing notice) |
| suspended / inactive / invalid key | reachable | no |
| never verified | unreachable | no |
| active / grace, last success ≤ 48 h ago | unreachable | yes |
| active / grace, last success > 48 h ago | unreachable | no |

Only HTTP 200 and 401 change the decision; 429, 5xx and timeouts keep the previous state. After a
change, the storefront follows within about 6 minutes (1 minute of cache on the store route plus 5
minutes in the Next.js component).

## Installation order

The SDK checks that the bootstrapper is the first script of the page. On a Next.js storefront it is
not: React always places Next.js's own `async` scripts above any inline script in `<head>`, so the SDK
reports `INSTALLATION_ORDER_WARNING` and `Proteside.getStatus().installationOrderValid` is `false`. We
tested the official starter (Next.js 15.3.9 and 16.5, production build): when the
bootstrapper ran, none of those Next.js scripts had executed yet (`webpackChunk_N_E` did not exist).
To hide the warning, open the alert in the Proteside dashboard (**Alerts**) and choose **Stop warning
for this store**. On storefronts that render HTML without that reordering, put the tag first and the
warning does not appear.

## Content-Security-Policy

- `script-src`: the hash shown in the admin under Diagnostics (or a nonce: `<ProtesideScript nonce={…} />`)
  and `https://cdn.proteside.com`.
- `connect-src`: `https://app.proteside.com` and `https://cdn.proteside.com`.

The hash changes when your inline rules change; with a strict CSP, prefer a nonce.

## External services and data sent

- **From the Medusa server** (on save, on **Check status** and by the scheduled job):
  `GET https://app.proteside.com/api/sdk/status` with the SDK key, the storefront URL, `platform=medusa`
  and the plugin version, and `GET https://app.proteside.com/api/sdk/config` with the SDK key (active
  rules, GTM containers, release channel). No customer data is sent.
- **From the shopper's browser**, on the selected pages only, the SDK loads
  `https://cdn.proteside.com/v1/shield.js` and calls `https://app.proteside.com/api/sdk/config`,
  `/api/sdk/events` (security events, with card numbers, CVV, passwords and payment keys removed) and,
  when a dynamic Pix charge is shown, `/api/sdk/pix-location`. To detect modified scripts it downloads
  the external scripts the page already loads, without cookies.

By using Proteside you agree to the [Terms of Use](https://proteside.com/termos) and the
[Privacy Policy](https://proteside.com/privacidade). As the store owner, inform your shoppers as GDPR /
LGPD require. Details of what the SDK collects: <https://docs.proteside.com>.

## What it does not do

- It does not add the Proteside trust badge: that is a static snippet you copy from the dashboard
  (Settings → Store).
- It never calls Proteside while rendering a page, and stores no secret (the SDK key is public).

## Limitations

- When a Next.js page answers 404 through `notFound()` (for example, the starter's checkout without a
  cart), Next.js renders the `<head>` in the browser and the inline script does not run on that page.
  No payment happens there; the next page with a regular response loads the protection.
- Tested with Medusa 2.22.7 and 2.25.8 and the official Next.js starter only.
- `proteside.tsx` lives in your storefront: updating the npm package does not update it. Copy the file
  again when the changelog says it changed (last change: 1.0.3).

## Development

```bash
npm install
npm test                 # unit tests (node --test)
npm run typecheck
npm run build            # medusa plugin:build
npx medusa plugin:publish && npx medusa plugin:add @proteside/medusa   # local install (yalc)
```

## Support

<team@proteside.com> · <https://docs.proteside.com>

## License

MIT
