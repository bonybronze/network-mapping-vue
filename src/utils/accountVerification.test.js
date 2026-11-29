import assert from 'node:assert/strict'
import test from 'node:test'
import { withAccountVerification } from './accountVerification.js'

const required = { status: 403, data: { error: { code: 'step_up_required' } } }

test('retries the same action once with verification for the requested purpose', async () => {
  const calls = []
  let attempts = 0
  const success = { status: 200 }
  const response = await withAccountVerification(
    async () => ++attempts === 1 ? required : success,
    async purpose => { calls.push(purpose); return true },
    'profile_update'
  )
  assert.strictEqual(response, success)
  assert.deepEqual(calls, ['profile_update'])
  assert.equal(attempts, 2)
})

test('cancellation does not retry a pending binding', async () => {
  let attempts = 0
  const response = await withAccountVerification(
    async () => { attempts++; return required },
    async purpose => { assert.equal(purpose, 'totp_binding'); return false },
    'totp_binding'
  )
  assert.equal(response, null)
  assert.equal(attempts, 1)
})

test('a different denial is returned directly without prompting', async () => {
  const denied = { status: 403, data: { error: { code: 'scope_denied' } } }
  assert.strictEqual(await withAccountVerification(
    async () => denied,
    async () => assert.fail('verification should only answer a step-up challenge'),
    'profile_update'
  ), denied)
})
