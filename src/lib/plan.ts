/**
 * Plan name as the merchant sees it in the Proteside dashboard. The status endpoint returns the
 * internal id (`essential`, `business_100k`), which is not the commercial name.
 */
export function planLabel(id: string | null): string | null {
  if (!id) return null
  if (id === 'essential') return 'Store'
  const business = /^business_(\d+)k$/.exec(id)
  if (business) return `Business ${business[1]}K`
  const text = id.replace(/_/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
