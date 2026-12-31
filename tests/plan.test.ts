import { strict as assert } from 'node:assert'
import { it } from 'node:test'
import { planLabel } from '../src/lib/plan'

it('shows the commercial plan name instead of the internal id', () => {
  assert.equal(planLabel('essential'), 'Store')
  assert.equal(planLabel('business_50k'), 'Business 50K')
  assert.equal(planLabel('business_500k'), 'Business 500K')
  assert.equal(planLabel('enterprise'), 'Enterprise')
  assert.equal(planLabel('some_new_plan'), 'Some new plan')
  assert.equal(planLabel(null), null)
})
