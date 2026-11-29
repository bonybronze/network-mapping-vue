import assert from 'node:assert/strict'
import test from 'node:test'
import { withAccountVerification } from './accountVerification.js'

const required = { status: 403, data: { code: 'step_up_required' } }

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
  const legacyResponse = { status: 403, data: { error: { code: 'step_up_required' } } }
  let attempts = 0
  const response = await withAccountVerification(
    async () => { attempts++; return legacyResponse },
    async purpose => { assert.equal(purpose, 'totp_binding'); return false },
    'totp_binding'
  )
  assert.equal(response, null)
  assert.equal(attempts, 1)
})

test('a different denial is returned directly without prompting', async () => {
  const denied = { status: 403, data: { code: 'permission_denied' } }
  assert.strictEqual(await withAccountVerification(
    async () => denied,
    async () => assert.fail('verification should only answer a step-up challenge'),
    'profile_update'
  ), denied)
})

test('an audit export retries a rejected challenge delivered as a JSON blob', async () => {
  const response = { status: 200, data: new Blob(['csv']) }
  const challenge = { ...required, data: new Blob([JSON.stringify(required.data)]) }
  let attempts = 0
  assert.equal(await withAccountVerification(async () => {
    if (++attempts === 1) throw { response: challenge }
    return response
  }, async () => true), response)
  assert.equal(attempts, 2)
})

test('a failed retry is propagated without opening another verification dialog', async () => {
  const failure = { response: required }
  let prompts = 0
  await assert.rejects(withAccountVerification(async () => { throw failure }, async () => {
    prompts++
    return true
  }), error => error === failure)
  assert.equal(prompts, 1)
})

test('a non-JSON download error preserves the original HTTP failure', async () => {
  const failure = { response: { status: 403, data: new Blob(['Forbidden']) } }
  await assert.rejects(withAccountVerification(
    async () => { throw failure },
    async () => assert.fail('a different denial should never prompt for verification')
  ), error => error === failure)
})
