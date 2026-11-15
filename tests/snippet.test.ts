import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import vm from 'node:vm'
import { BOOTSTRAPPER_FILE_SHA256, BOOTSTRAPPER_JS, BOOTSTRAPPER_VERSION } from '../src/lib/bootstrapper'
import { PLUGIN_VERSION } from '../src/lib/constants'
import { DEFAULT_PAGES, patternSources } from '../src/lib/pages'
import {
  composeSnippet,
  filterInline,
  inlineConfigJs,
  isTrustedCdnBase,
  loaderJs,
  normalizeCalibration,
  shieldUrl,
} from '../src/lib/snippet'

const KEY = 'pk_live_3f9c1a7b2e4d6f8a0c1e3b5d7f9a1c3e'
const ROOT = join(__dirname, '..')
const PATTERNS = patternSources(DEFAULT_PAGES, [])

describe('bundled bootstrapper', () => {
  it('the embedded constant is bootstrapper/bootstrapper.min.js, version 1.1.3, contract hash', () => {
    const raw = readFileSync(join(ROOT, 'bootstrapper', 'bootstrapper.min.js'), 'utf8')
    assert.equal(BOOTSTRAPPER_JS, raw.trim())
    assert.equal(BOOTSTRAPPER_VERSION, readFileSync(join(ROOT, 'bootstrapper', 'VERSION'), 'utf8').trim())
    assert.equal(BOOTSTRAPPER_VERSION, '1.1.3')
    const hash = 'sha256-' + createHash('sha256').update(raw, 'utf8').digest('base64')
    assert.equal(hash, BOOTSTRAPPER_FILE_SHA256)
    assert.equal(hash, 'sha256-t2ypUgwBPt6N82k2gXq5D5ZHIdxOXxhj6ZISJatVbg8=')
  })

  it('plugin version matches package.json', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    assert.equal(PLUGIN_VERSION, pkg.version)
  })
})

describe('inline config', () => {
  it('filters rules and GTM ids to the shapes the bootstrapper understands', () => {
    const f = filterInline(
      [
        { type: 'block', target: 'domain', value: 'evil.example' },
        { type: 'allow', target: 'hash', value: 'sha256-abc' },
        { type: 'block', target: 'regex', value: 'x' },
        { type: 'deny', target: 'src', value: 'x' },
        { type: 'block', target: 'src', value: '' },
        null,
        'nope',
      ],
      ['GTM-ABC123', 'GTM-abc', 'UA-1', 'GTM-ABC123', 42],
    )
    assert.deepEqual(f.rules, [
      { type: 'block', target: 'domain', value: 'evil.example' },
      { type: 'allow', target: 'hash', value: 'sha256-abc' },
    ])
    assert.deepEqual(f.gtm, ['GTM-ABC123'])
  })

  it('emits nothing when both lists are empty', () => {
    assert.equal(inlineConfigJs(filterInline([], [])), '')
    assert.equal(inlineConfigJs(null), '')
  })

  it('escapes < so a value can never close the tag', () => {
    const js = inlineConfigJs(filterInline([{ type: 'block', target: 'src', value: '</script><script>alert(1)' }], []))
    assert.ok(!/<\/script/i.test(js))
    assert.ok(js.includes('\\u003c/script'))
  })
})

describe('composed script', () => {
  it('without rules: starts with "use strict"; and is the bootstrapper followed by the loader', () => {
    const s = composeSnippet({ key: KEY, channel: 'stable', patterns: PATTERNS, inline: null })
    assert.ok(s.js.startsWith('"use strict";var __ProteBoots'))
    assert.ok(s.js.startsWith(BOOTSTRAPPER_JS))
    assert.equal(s.inlineRules, 0)
  })

  it('with rules: the inline config is spliced right after "use strict"; in the same script', () => {
    const s = composeSnippet({
      key: KEY,
      channel: 'stable',
      patterns: PATTERNS,
      inline: filterInline([{ type: 'block', target: 'domain', value: 'evil.example' }], ['GTM-ABC123']),
    })
    assert.ok(s.js.startsWith('"use strict";window.__PROTE_INLINE__={'))
    assert.ok(s.js.includes('{"rules":[{"type":"block","target":"domain","value":"evil.example"}],"gtm":["GTM-ABC123"]};var __ProteBoots'))
    assert.equal(s.inlineRules, 1)
    assert.equal(s.inlineGtm, 1)
  })

  it('html is a single inline script with the anti-optimizer attributes, no src', () => {
    const s = composeSnippet({ key: KEY, channel: 'stable', patterns: PATTERNS, inline: null })
    assert.equal((s.html.match(/<script/g) ?? []).length, 1)
    assert.ok(s.html.includes('<script id="proteside-bootstrapper" data-cfasync="false" data-no-optimize="1" data-nowprocket data-pagespeed-no-defer>'))
    assert.ok(!/<script[^>]*\ssrc=/.test(s.html))
    const openTag = s.html.slice(s.html.indexOf('<script'), s.html.indexOf('>', s.html.indexOf('<script')) + 1)
    assert.ok(!/\s(async|defer|type)(=|\s|>)/.test(openTag), 'the inline tag is synchronous and classic')
    assert.equal(s.sha256, 'sha256-' + createHash('sha256').update(s.js, 'utf8').digest('base64'))
  })

  it('rejects a malformed key and invalid pattern sources', () => {
    assert.throws(() => loaderJs({ key: 'pk_live_123', channel: 'stable', patterns: PATTERNS }))
    assert.throws(() => loaderJs({ key: KEY, channel: 'stable', patterns: ['(['] }))
  })
})

describe('shield.js URL and options', () => {
  it('stable and latest channels', () => {
    assert.equal(shieldUrl('stable'), 'https://cdn.proteside.com/v1/shield.js')
    assert.equal(shieldUrl('latest'), 'https://cdn.proteside.com/v1/latest/shield.js')
  })

  it('cdnBase is only trusted on https proteside.com addresses', () => {
    assert.ok(isTrustedCdnBase('https://cdn.proteside.com/v1'))
    assert.ok(isTrustedCdnBase('https://cdn2.proteside.com/v2/'))
    for (const bad of [
      'http://cdn.proteside.com/v1',
      'https://cdn.proteside.com.evil.io/v1',
      'https://evilproteside.com/v1',
      'https://user:pw@cdn.proteside.com/v1',
      'https://cdn.proteside.com:8443/v1',
      'https://cdn.proteside.com/v1?x=1',
      'https://cdn.proteside.com/v1#x',
      'javascript:alert(1)',
      42,
    ]) {
      assert.equal(isTrustedCdnBase(bad), false, String(bad))
    }
    assert.equal(shieldUrl('stable', 'https://evil.example/v1'), 'https://cdn.proteside.com/v1/shield.js')
    assert.equal(shieldUrl('latest', 'https://cdn2.proteside.com/v9/'), 'https://cdn2.proteside.com/v9/latest/shield.js')
  })

  it('calibration accepts whole numbers 10 to 120 only', () => {
    assert.equal(normalizeCalibration(10), 10)
    assert.equal(normalizeCalibration('120'), 120)
    assert.equal(normalizeCalibration(9), null)
    assert.equal(normalizeCalibration(121), null)
    assert.equal(normalizeCalibration(30.5), null)
    assert.equal(normalizeCalibration(''), null)
    assert.equal(normalizeCalibration(null), null)
  })
})

/** Runs the loader in a minimal fake browser and returns the inserted scripts and SDK calls. */
function runLoader(js: string, initialPath: string) {
  const inserted: Array<{ src: string; async: boolean; attrs: Record<string, string> }> = []
  const listeners: Record<string, Array<() => void>> = {}
  const pageChanged: string[] = []
  const location = { pathname: initialPath }
  const history = {
    pushState(_s: unknown, _t: string, url: string) {
      location.pathname = url.split(/[?#]/)[0]
    },
    replaceState(_s: unknown, _t: string, url: string) {
      location.pathname = url.split(/[?#]/)[0]
    },
  }
  const document = {
    head: {
      appendChild(el: { src: string; async: boolean; attrs: Record<string, string> }) {
        inserted.push(el)
      },
    },
    documentElement: null,
    createElement() {
      return {
        src: '',
        async: false,
        attrs: {} as Record<string, string>,
        setAttribute(k: string, v: string) {
          this.attrs[k] = v
        },
      }
    },
  }
  const window: Record<string, unknown> = {
    location,
    history,
    addEventListener(type: string, fn: () => void) {
      ;(listeners[type] ??= []).push(fn)
    },
  }
  const context = vm.createContext({ window, document, RegExp })
  vm.runInContext(js, context)
  return {
    inserted,
    pageChanged,
    window,
    push(path: string) {
      history.pushState.call(window.history, null, '', path)
    },
    replace(path: string) {
      ;(window.history as typeof history).replaceState(null, '', path)
    },
    back(path: string) {
      location.pathname = path
      for (const fn of listeners.popstate ?? []) fn()
    },
    sdkReady() {
      window.Proteside = { pageChanged: (p: string) => pageChanged.push(p) }
    },
    pushPatched(path: string) {
      ;(window.history as typeof history).pushState(null, '', path)
    },
  }
}

describe('loader behaviour in the browser', () => {
  const js = loaderJs({ key: KEY, channel: 'stable', patterns: PATTERNS, calibration: 30 })

  it('on a selected page, inserts shield.js once with data-key, data-api and data-calibration', () => {
    const b = runLoader(js, '/dk/checkout')
    assert.equal(b.inserted.length, 1)
    assert.equal(b.inserted[0].src, 'https://cdn.proteside.com/v1/shield.js')
    assert.equal(b.inserted[0].async, true)
    assert.deepEqual(b.inserted[0].attrs, {
      'data-key': KEY,
      'data-api': 'https://app.proteside.com/api/sdk',
      'data-calibration': '30',
    })
    const meta = b.window.__PROTESIDE_MEDUSA__ as { version: string }
    assert.equal(meta.version, PLUGIN_VERSION)
  })

  it('on other pages it inserts nothing until a client-side navigation reaches a selected page', () => {
    const b = runLoader(js, '/dk/products/shirt')
    assert.equal(b.inserted.length, 0)
    b.pushPatched('/dk/cart')
    assert.equal(b.inserted.length, 0, 'cart is off by default')
    b.pushPatched('/dk/checkout?step=address')
    assert.equal(b.inserted.length, 1, 'arriving at the checkout loads the SDK')
  })

  it('after the SDK loaded, route changes between selected pages call Proteside.pageChanged()', () => {
    const b = runLoader(js, '/dk/checkout')
    b.sdkReady()
    b.replace('/dk/checkout') // same path (query change, scroll state): ignored
    b.pushPatched('/dk/order/order_01ABC/confirmed')
    b.pushPatched('/dk/store') // not selected: no page view
    b.back('/dk/checkout')
    assert.deepEqual(b.pageChanged, ['/dk/order/order_01ABC/confirmed', '/dk/checkout'])
    assert.equal(b.inserted.length, 1, 'shield.js is never inserted twice')
  })

  it('a second copy of the script on the same page does nothing', () => {
    const b = runLoader(js + js, '/checkout')
    assert.equal(b.inserted.length, 1)
  })

  it('latest channel and custom patterns', () => {
    const custom = loaderJs({ key: KEY, channel: 'latest', patterns: patternSources({ ...DEFAULT_PAGES, checkout: false, order_confirmation: false }, ['/promo/*']) })
    const b = runLoader(custom, '/promo/black-friday')
    assert.equal(b.inserted[0].src, 'https://cdn.proteside.com/v1/latest/shield.js')
    assert.equal(b.inserted[0].attrs['data-calibration'], undefined)
    assert.equal(runLoader(custom, '/dk/checkout').inserted.length, 0)
  })
})
