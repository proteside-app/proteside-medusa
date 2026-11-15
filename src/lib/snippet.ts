/**
 * Composition of the single inline <script> the storefront prints first in <head>.
 *
 * Content = bootstrapper (bundled, never fetched at runtime) with the optional inline config spliced
 * right after `"use strict";`, followed by a small loader:
 *
 * - The bootstrapper runs on every page that prints the tag. It only records and patches; it sends
 *   nothing and does not count page views. It has to run on the first page load because a Next.js
 *   storefront reaches the checkout with client-side navigation, without a new document.
 * - `shield.js` (the SDK) is inserted only when the path matches one of the selected pages, either on
 *   the first load or after a client-side route change (history.pushState/replaceState/popstate).
 *   Later route changes between selected pages call `Proteside.pageChanged(path)`.
 *
 * shield.js is inserted by the loader instead of being a literal `<script async src>` because React
 * (Next.js App Router) hoists `async src` scripts above inline ones, which would run the SDK before
 * the bootstrapper. A script element created at runtime still carries `data-key`/`data-api`, which
 * the SDK reads from `document.currentScript`.
 */
import { createHash } from 'node:crypto'
import { BOOTSTRAPPER_JS, BOOTSTRAPPER_VERSION } from './bootstrapper'
import {
  CALIBRATION_MAX,
  CALIBRATION_MIN,
  CDN_BASE,
  GTM_ID_RE,
  INLINE_TAG_ATTRS,
  PLUGIN_VERSION,
  SDK_API_URL,
  SDK_KEY_RE,
  type ReleaseChannel,
} from './constants'

const USE_STRICT = '"use strict";'

export interface InlineRule {
  type: 'block' | 'allow'
  target: 'domain' | 'src' | 'hash'
  value: string
}

export interface FilteredInline {
  rules: InlineRule[]
  gtm: string[]
}

/** Keeps only the shapes the bootstrapper understands: block/allow rules on domain/src/hash, and GTM-… ids. */
export function filterInline(rules: unknown, gtm: unknown): FilteredInline {
  const outRules: InlineRule[] = []
  if (Array.isArray(rules)) {
    for (const r of rules) {
      if (!r || typeof r !== 'object') continue
      const { type, target, value } = r as Record<string, unknown>
      if (
        (type === 'block' || type === 'allow') &&
        (target === 'domain' || target === 'src' || target === 'hash') &&
        typeof value === 'string' &&
        value.length > 0
      ) {
        outRules.push({ type, target, value })
      }
    }
  }
  const outGtm: string[] = []
  if (Array.isArray(gtm)) {
    for (const g of gtm) {
      if (typeof g === 'string' && GTM_ID_RE.test(g) && !outGtm.includes(g)) outGtm.push(g)
    }
  }
  return { rules: outRules, gtm: outGtm }
}

/** JSON as a JS literal that can never close the surrounding <script> tag. */
function jsLiteral(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/** `window.__PROTE_INLINE__={…};`, or '' when both lists are empty. */
export function inlineConfigJs(inline: FilteredInline | null): string {
  if (!inline || (inline.rules.length === 0 && inline.gtm.length === 0)) return ''
  return `window.__PROTE_INLINE__=${jsLiteral({ rules: inline.rules, gtm: inline.gtm })};`
}

/** Bootstrapper with the inline config spliced right after `"use strict";`, in the same script. */
export function bootstrapperJs(inline: FilteredInline | null): string {
  const cfg = inlineConfigJs(inline)
  if (!cfg) return BOOTSTRAPPER_JS
  return USE_STRICT + cfg + BOOTSTRAPPER_JS.slice(USE_STRICT.length)
}

/**
 * The CDN base returned by GET /api/sdk/status is only used when it is an https:// proteside.com
 * address without credentials, port, query or fragment. Anything else falls back to the default.
 */
export function isTrustedCdnBase(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 200) return false
  return /^https:\/\/([a-z0-9-]+\.)*proteside\.com(\/[A-Za-z0-9._~/-]*)?$/i.test(value)
}

export function shieldUrl(channel: ReleaseChannel, cdnBase?: string | null): string {
  const base = (isTrustedCdnBase(cdnBase) ? cdnBase : CDN_BASE).replace(/\/+$/, '')
  return channel === 'latest' ? `${base}/latest/shield.js` : `${base}/shield.js`
}

export function normalizeCalibration(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isInteger(n)) return null
  if (n < CALIBRATION_MIN || n > CALIBRATION_MAX) return null
  return n
}

export interface LoaderOptions {
  key: string
  channel: ReleaseChannel
  cdnBase?: string | null
  calibration?: number | null
  /** Regular expression sources matched against location.pathname. */
  patterns: string[]
}

/** The loader that follows the bootstrapper in the same <script>. */
export function loaderJs(opts: LoaderOptions): string {
  if (!SDK_KEY_RE.test(opts.key)) throw new Error('invalid SDK key format')
  for (const p of opts.patterns) new RegExp(p) // throws on an invalid source
  const cal = normalizeCalibration(opts.calibration)
  return (
    ';(function(){try{var w=window,d=document;if(w.__PROTESIDE_MEDUSA__)return;' +
    `var P=${jsLiteral(opts.patterns)},R=[],i;for(i=0;i<P.length;i++)R.push(new RegExp(P[i]));` +
    'function m(p){for(var j=0;j<R.length;j++)if(R[j].test(p))return true;return false}' +
    'var st={loaded:false,path:w.location.pathname};' +
    'function load(){if(st.loaded)return;st.loaded=true;var s=d.createElement("script");s.async=true;' +
    `s.setAttribute("data-key",${jsLiteral(opts.key)});` +
    `s.setAttribute("data-api",${jsLiteral(SDK_API_URL)});` +
    (cal !== null ? `s.setAttribute("data-calibration","${cal}");` : '') +
    `s.src=${jsLiteral(shieldUrl(opts.channel, opts.cdnBase))};` +
    '(d.head||d.documentElement).appendChild(s)}' +
    'function nav(){var p=w.location.pathname;if(p===st.path)return;st.path=p;if(!m(p))return;' +
    'if(!st.loaded){load();return}' +
    'try{var X=w.Proteside;if(X&&typeof X.pageChanged==="function")X.pageChanged(p)}catch(e){}}' +
    `w.__PROTESIDE_MEDUSA__={version:${jsLiteral(PLUGIN_VERSION)},check:nav,matches:m,state:st};` +
    'if(m(st.path))load();' +
    'var h=w.history;if(h){["pushState","replaceState"].forEach(function(k){var o=h[k];if(typeof o!=="function")return;' +
    'h[k]=function(){var r=o.apply(this,arguments);try{nav()}catch(e){}return r}})}' +
    'w.addEventListener("popstate",function(){try{nav()}catch(e){}})' +
    '}catch(e){}})();'
  )
}

export interface ComposeOptions extends LoaderOptions {
  inline: FilteredInline | null
}

export interface ComposedSnippet {
  /** Body of the inline <script> (no tag). */
  js: string
  /** Full tag, ready to print as the first item of <head>. */
  html: string
  /** CSP hash source of `js`. */
  sha256: string
  /** Attributes to put on the tag when the framework renders it (React: spread onto <script>). */
  attributes: Record<string, string>
  bootstrapperVersion: string
  inlineRules: number
  inlineGtm: number
}

export function scriptSha256(js: string): string {
  return 'sha256-' + createHash('sha256').update(js, 'utf8').digest('base64')
}

export function composeSnippet(opts: ComposeOptions): ComposedSnippet {
  const js = bootstrapperJs(opts.inline) + loaderJs(opts)
  if (/<\/script/i.test(js)) throw new Error('script body must not contain </script')
  const attributes: Record<string, string> = { id: 'proteside-bootstrapper', ...INLINE_TAG_ATTRS }
  const attrs = Object.entries(attributes)
    .map(([k, v]) => (v === '' ? k : `${k}="${v}"`))
    .join(' ')
  return {
    js,
    html: `<!-- Proteside Start --><script ${attrs}>${js}</script><!-- Proteside End -->`,
    sha256: scriptSha256(js),
    attributes,
    bootstrapperVersion: BOOTSTRAPPER_VERSION,
    inlineRules: opts.inline?.rules.length ?? 0,
    inlineGtm: opts.inline?.gtm.length ?? 0,
  }
}
