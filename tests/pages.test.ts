import { strict as assert } from 'node:assert'
import { describe, it } from 'node:test'
import { DEFAULT_PAGES, globToRegexSource, normalizePages, parseCustomPatterns, pathMatches, patternSources } from '../src/lib/pages'

describe('page targets (paths of the Medusa Next.js starter, with and without a country prefix)', () => {
  const def = patternSources(DEFAULT_PAGES, [])

  it('defaults: checkout (every step) and order confirmation', () => {
    for (const p of ['/dk/checkout', '/checkout', '/dk/checkout/', '/us/checkout?step=payment', '/pt-br/checkout/review', '/dk/order/order_01JABC/confirmed', '/order/o1/confirmed/']) {
      assert.equal(pathMatches(def, p), true, p)
    }
    for (const p of ['/', '/dk', '/dk/cart', '/dk/store', '/dk/products/shirt', '/dk/account', '/dk/order/o1', '/dk/order/o1/transfer/t/accept', '/a/b/checkout', '/dk/checkouts']) {
      assert.equal(pathMatches(def, p), false, p)
    }
  })

  it('optional targets', () => {
    const all = patternSources({ ...DEFAULT_PAGES, cart: true, account: true, catalog: true }, [])
    for (const p of ['/dk/cart', '/cart/', '/dk/account', '/dk/account/orders/details/o1', '/dk/store', '/dk/products/shirt', '/dk/categories/shirts', '/dk/collections/summer']) {
      assert.equal(pathMatches(all, p), true, p)
    }
    assert.equal(pathMatches(all, '/dk'), false)
  })

  it('entire store matches everything and short-circuits the rest', () => {
    const s = patternSources({ ...DEFAULT_PAGES, all_store: true }, ['/x/*'])
    assert.deepEqual(s, ['^/.*$'])
    assert.equal(pathMatches(s, '/'), true)
    assert.equal(pathMatches(s, '/dk/anything/at/all'), true)
  })

  it('nothing selected → no patterns', () => {
    assert.deepEqual(patternSources(normalizePages({ checkout: false, order_confirmation: false }), []), [])
  })
})

describe('custom patterns', () => {
  it('parses one pattern per line and drops invalid lines', () => {
    const parsed = parseCustomPatterns('  /promo/*\n\nno-slash\n/a b\n/ok/<x>\n/promo/*\r\n/' + 'x'.repeat(250) + '\n/*/pagamento')
    assert.deepEqual(parsed, ['/promo/*', '/*/pagamento'])
    assert.deepEqual(parseCustomPatterns(undefined), [])
  })

  it('* matches any run of characters, the trailing slash is optional, regex characters are literal', () => {
    assert.equal(globToRegexSource('/promo/*'), '^/promo/.*/?$')
    const s = patternSources({ ...DEFAULT_PAGES, checkout: false, order_confirmation: false }, ['/*/pagamento', '/a.b/', '/x+(y)'])
    assert.equal(pathMatches(s, '/dk/pagamento'), true)
    assert.equal(pathMatches(s, '/dk/pagamento/'), true)
    assert.equal(pathMatches(s, '/a.b'), true)
    assert.equal(pathMatches(s, '/aXb'), false)
    assert.equal(pathMatches(s, '/x+(y)'), true)
    assert.equal(pathMatches(s, '/xx(y)'), false)
  })

  it('normalizePages keeps only known booleans', () => {
    assert.deepEqual(normalizePages({ cart: true, checkout: 'yes', foo: true }), { ...DEFAULT_PAGES, cart: true })
    assert.deepEqual(normalizePages(null), DEFAULT_PAGES)
  })
})
