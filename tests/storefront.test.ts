import { strict as assert } from 'node:assert'
import { afterEach, describe, it } from 'node:test'

// The storefront component reads its variables when the module loads, so each case imports a fresh copy.
const VARS = ['MEDUSA_BACKEND_URL', 'NEXT_PUBLIC_MEDUSA_BACKEND_URL', 'NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY']
const SCRIPT = { id: 'proteside-bootstrapper', attributes: { id: 'proteside-bootstrapper' }, js: '1', sha256: 'sha256-x' }
const realFetch = globalThis.fetch
const realWarn = console.warn
let copy = 0

async function run(env: Record<string, string>, answer: () => Promise<Response>) {
  for (const v of VARS) delete process.env[v]
  Object.assign(process.env, env)
  const urls: string[] = []
  const warnings: string[] = []
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url))
    return answer()
  }) as typeof fetch
  console.warn = (m: string) => void warnings.push(m)
  const mod = await import(`../storefront/nextjs/proteside.tsx?copy=${copy++}`)
  const get = (mod.getProtesideScript ?? mod.default.getProtesideScript) as () => Promise<unknown>
  const script = await get()
  await get() // the second call must not repeat the warning
  return { script, urls, warnings }
}
const ok = async () => new Response(JSON.stringify({ enabled: true, script: SCRIPT }))
const KEY = { NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: 'pk_1' }

afterEach(() => {
  globalThis.fetch = realFetch
  console.warn = realWarn
  for (const v of VARS) delete process.env[v]
})

describe('Next.js storefront component', () => {
  it('reads the backend address from either variable of the official starters', async () => {
    for (const name of ['NEXT_PUBLIC_MEDUSA_BACKEND_URL', 'MEDUSA_BACKEND_URL']) {
      const r = await run({ ...KEY, [name]: 'http://medusa.test/' }, ok)
      assert.deepEqual(r.script, SCRIPT, name)
      assert.equal(r.urls[0], 'http://medusa.test/store/proteside/snippet')
      assert.deepEqual(r.warnings, [])
    }
  })

  it('never fails silently: warns once when a variable is missing or Medusa does not answer', async () => {
    const url = { NEXT_PUBLIC_MEDUSA_BACKEND_URL: 'http://medusa.test' }
    const cases: Array<[Record<string, string>, () => Promise<Response>, RegExp]> = [
      [KEY, ok, /NEXT_PUBLIC_MEDUSA_BACKEND_URL/],
      [url, ok, /NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY/],
      [{ ...KEY, ...url }, async () => new Response('{}', { status: 404 }), /HTTP 404/],
      [{ ...KEY, ...url }, async () => { throw new Error('ECONNREFUSED') }, /could not be reached/],
    ]
    for (const [env, answer, expected] of cases) {
      const r = await run(env, answer)
      assert.equal(r.script, null)
      assert.equal(r.warnings.length, 1, String(expected))
      assert.match(r.warnings[0], /^\[proteside\] /)
      assert.match(r.warnings[0], expected)
    }
  })

  it('prints nothing, without a warning, when the plugin answers enabled: false', async () => {
    const r = await run({ ...KEY, NEXT_PUBLIC_MEDUSA_BACKEND_URL: 'http://medusa.test' }, async () => new Response('{"enabled":false,"reason":"not_entitled"}'))
    assert.equal(r.script, null)
    assert.deepEqual(r.warnings, [])
  })
})
