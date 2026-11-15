/**
 * Where the protection loads.
 *
 * A Medusa storefront is a separate app (Next.js in the official starter), so the backend cannot see
 * which page is being rendered. Instead the plugin sends the storefront a list of path patterns; the
 * inline script matches them against `location.pathname`, on the first load and on every client-side
 * route change.
 *
 * The built-in targets accept an optional first path segment, which is how storefronts prefix the
 * country or locale (`/dk/checkout`, `/pt-br/checkout`).
 */

export const PAGE_TARGETS = ['checkout', 'order_confirmation', 'cart', 'account', 'catalog', 'all_store'] as const
export type PageTarget = (typeof PAGE_TARGETS)[number]

export type PageSettings = Record<PageTarget, boolean>

/** Defaults: checkout and order confirmation on (the SDK uses the confirmation page to confirm card payments). */
export const DEFAULT_PAGES: PageSettings = {
  checkout: true,
  order_confirmation: true,
  cart: false,
  account: false,
  catalog: false,
  all_store: false,
}

const PREFIX = '(?:/[^/]+)?'

/** Regular expression sources (matched against the URL path, without query or fragment). */
export const TARGET_PATTERNS: Record<PageTarget, string> = {
  checkout: `^${PREFIX}/checkout(?:/.*)?$`,
  order_confirmation: `^${PREFIX}/order/[^/]+/confirmed/?$`,
  cart: `^${PREFIX}/cart/?$`,
  account: `^${PREFIX}/account(?:/.*)?$`,
  catalog: `^${PREFIX}/(?:store|products|categories|collections)(?:/.*)?$`,
  all_store: '^/.*$',
}

export const MAX_CUSTOM_PATTERNS = 50
export const MAX_CUSTOM_PATTERN_LENGTH = 200

/** Keeps only known boolean flags; anything missing falls back to the default. */
export function normalizePages(input: unknown): PageSettings {
  const out: PageSettings = { ...DEFAULT_PAGES }
  if (input && typeof input === 'object') {
    for (const k of PAGE_TARGETS) {
      const v = (input as Record<string, unknown>)[k]
      if (typeof v === 'boolean') out[k] = v
    }
  }
  return out
}

/**
 * Custom patterns, one per line. A pattern is a path that starts with `/`; `*` matches any run of
 * characters (including `/`). Lines that do not start with `/`, are too long or contain characters
 * outside the URL path alphabet are dropped.
 */
export function parseCustomPatterns(text: unknown): string[] {
  if (typeof text !== 'string') return []
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.length > MAX_CUSTOM_PATTERN_LENGTH) continue
    if (!line.startsWith('/')) continue
    if (!/^[A-Za-z0-9\-._~%!$&'()*+,;=:@/]+$/.test(line)) continue
    if (!out.includes(line)) out.push(line)
    if (out.length >= MAX_CUSTOM_PATTERNS) break
  }
  return out
}

/** `/promo/*` → `^/promo/.*\/?$` (a trailing slash is always optional). */
export function globToRegexSource(glob: string): string {
  const trimmed = glob.length > 1 ? glob.replace(/\/+$/, '') : glob
  const body = trimmed
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return `^${body}/?$`
}

/** Regular expression sources for the enabled targets plus the custom patterns. "Entire store" short-circuits. */
export function patternSources(pages: PageSettings, custom: string[]): string[] {
  if (pages.all_store) return [TARGET_PATTERNS.all_store]
  const out: string[] = []
  for (const k of PAGE_TARGETS) {
    if (k !== 'all_store' && pages[k]) out.push(TARGET_PATTERNS[k])
  }
  for (const c of custom) out.push(globToRegexSource(c))
  return out
}

/** Server-side twin of the matcher that runs in the browser (used by tests and the storefront helper). */
export function pathMatches(sources: string[], path: string): boolean {
  const p = path.split(/[?#]/)[0] || '/'
  return sources.some((s) => new RegExp(s).test(p))
}
