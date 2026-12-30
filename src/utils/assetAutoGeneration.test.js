import assert from 'node:assert/strict'
import test from 'node:test'
import { formatDetailAutoGeneration, shouldTriggerDetailGeneration } from './assetAutoGeneration.js'

test('shouldTriggerDetailGeneration defaults to true and respects opt-out flags', () => {
  assert.equal(shouldTriggerDetailGeneration('?domain=mxn.mxhichina.com'), true)
  assert.equal(shouldTriggerDetailGeneration('?ip=192.0.2.1&generate=1'), true)
  assert.equal(shouldTriggerDetailGeneration('?domain=mxn.mxhichina.com&generate=0'), false)
  assert.equal(shouldTriggerDetailGeneration('?ip=192.0.2.1&generate=false'), false)
})

test('formatDetailAutoGeneration surfaces created/existing/cooldown notices cleanly when missing', () => {
  const created = formatDetailAutoGeneration(
    { status: 'created', task_id: 'task-123' },
    { hasData: false },
  )
  assert.equal(created?.tone, 'info')
  assert.equal(created?.taskId, 'task-123')
  assert.equal(created?.suppressesError, true)
  assert.equal(created?.showRefresh, true)

  const existing = formatDetailAutoGeneration(
    { status: 'existing', task_id: 'task-456' },
    { hasData: false },
  )
  assert.equal(existing?.suppressesError, true)
  assert.equal(existing?.taskId, 'task-456')

  const cooldown = formatDetailAutoGeneration(
    { status: 'cooldown', next_eligible_at: 1700000000000, task_id: 'task-789' },
    { hasData: false, formatTime: () => '2026-01-01 12:00' },
  )
  assert.equal(cooldown?.tone, 'warning')
  assert.equal(cooldown?.suppressesError, true)
  assert.match(cooldown?.message || '', /2026-01-01 12:00/)
})

test('formatDetailAutoGeneration stays quiet for non-active statuses when data already exists', () => {
  assert.equal(formatDetailAutoGeneration({ status: 'fresh' }, { hasData: true }), null)
  assert.equal(formatDetailAutoGeneration({ status: 'disabled' }, { hasData: true }), null)
  assert.equal(formatDetailAutoGeneration({ status: 'out_of_scope' }, { hasData: true }), null)

  const staleCreated = formatDetailAutoGeneration(
    { status: 'created', task_id: 'task-refresh' },
    { hasData: true },
  )
  assert.equal(staleCreated?.tone, 'info')
  assert.equal(staleCreated?.taskId, 'task-refresh')
})
