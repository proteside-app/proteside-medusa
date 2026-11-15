/**
 * Proteside for Medusa: storefront component for Next.js (App Router), such as the official
 * Medusa Next.js starter.
 *
 * Copy this file into your storefront (for example src/lib/proteside.tsx) and render
 * <ProtesideScript /> as the FIRST child of <head> in the root layout (src/app/layout.tsx):
 *
 *   import { ProtesideScript } from "@lib/proteside"
 *
 *   export default function RootLayout(props: { children: React.ReactNode }) {
 *     return (
 *       <html lang="en" data-mode="light">
 *         <head>
 *           <ProtesideScript />
 *         </head>
 *         <body>…</body>
 *       </html>
 *     )
 *   }
 *
 * It reads the script from your Medusa server (GET /store/proteside/snippet, with the publishable
 * API key the starter already uses) and lets Next.js cache it for 5 minutes, so page loads never
 * wait on Proteside. When the plugin is not configured or the subscription is not active, the
 * endpoint answers `enabled: false` and nothing is rendered.
 *
 * Use a plain <script>, not next/script: the bootstrapper must run synchronously while the HTML is
 * parsed. The single inline script inserts shield.js by itself, only on the pages selected in the
 * Medusa admin, and follows client-side route changes.
 */

const BACKEND_URL = process.env.MEDUSA_BACKEND_URL
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY

/** Seconds Next.js keeps the script before asking Medusa again. */
const REVALIDATE_SECONDS = 300

type ProtesideScriptData = { id: string; attributes: Record<string, string>; js: string; sha256: string }

export async function getProtesideScript(): Promise<ProtesideScriptData | null> {
  if (!BACKEND_URL || !PUBLISHABLE_KEY) return null
  try {
    const res = await fetch(`${BACKEND_URL.replace(/\/+$/, "")}/store/proteside/snippet`, {
      headers: { "x-publishable-api-key": PUBLISHABLE_KEY },
      next: { revalidate: REVALIDATE_SECONDS, tags: ["proteside"] },
    })
    if (!res.ok) return null
    const data = (await res.json()) as { enabled?: boolean; script?: ProtesideScriptData }
    if (!data?.enabled || !data.script || typeof data.script.js !== "string") return null
    return data.script
  } catch {
    // Medusa unreachable: render nothing rather than break the page.
    return null
  }
}

export async function ProtesideScript({ nonce }: { nonce?: string } = {}) {
  const script = await getProtesideScript()
  if (!script) return null
  const { id, ...attributes } = script.attributes
  return <script id={id} nonce={nonce} {...attributes} dangerouslySetInnerHTML={{ __html: script.js }} />
}
