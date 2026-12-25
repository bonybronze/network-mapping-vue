import assert from 'node:assert/strict'
import test from 'node:test'
import { i18n } from '../i18n/index.js'
import { buildTaskTimeline, formatShortDuration } from './taskTimeline.js'

test('formatShortDuration formats milliseconds, seconds, minutes, and hours cleanly', () => {
  i18n.global.locale.value = 'zh-CN'
  assert.equal(formatShortDuration(1000, 1450), '450 ms')
  assert.equal(formatShortDuration(1000, 3500), '2.5 秒')
  assert.equal(formatShortDuration(0, 75000), '1 分 15 秒')
  assert.equal(formatShortDuration(0, 3660000), '1 小时 1 分')
})

test('buildTaskTimeline emits detailed execution, upload, projection, and derivation milestones', () => {
  i18n.global.locale.value = 'zh-CN'
  const task = {
    task_kind: 'ip',
    task_initiator: 'admin',
    dispatch_mode: 'automatic',
    scan_profile: 'service_inventory',
    task_target: ['192.0.2.0/24'],
    task_create_time: 1000,
    task_start_time: 3000,
    task_end_time: 65000,
    task_status: 'succeeded',
    scan_plan: {
      stages: [
        { type: 'port_discovery', required: true },
        { type: 'service_detection', required: true }
      ]
    },
    routing: { reason: 'ranked_candidate', target_geo: { country: 'US' } },
    execution_timeline: {
      routing_updated_at: 1500,
      maintenance_hold: false,
      upload: {
        batch_count: 3,
        observation_count: 1200,
        first_batch_at: 20000,
        last_batch_at: 64000,
        has_final_batch: true,
        protocol_version: 3,
        failed_batches: 0
      },
      projection: {
        created_at: 65000,
        processed_at: 67500,
        phase: 'promoting',
        processed_endpoints: 320,
        attempts: 1,
        last_error: null
      },
      os_detection: { processed_at: 69000, attempts: 1, last_error: null },
      web_detection: { processed_at: 70000, attempts: 1, last_error: null }
    },
    summary: { ip_count: 100, port_count: 320, result_count: 1200, vulnerability_count: 0 }
  }
  const exec = {
    status: 'succeeded',
    scanner_name: 'node-123',
    scanner_location: 'US-West',
    attempt_count: 1,
    task_start_time: 3000,
    task_end_time: 65000,
    projection_status: 'ready',
    summary: { ip_count: 100, port_count: 320, result_count: 1200 }
  }
  const steps = buildTaskTimeline(task, exec, { formatTime: v => `T+${v}`, canReadWeb: true })
  assert.deepEqual(steps.map(s => s.key), [
    'created',
    'routing',
    'started',
    'upload_first',
    'upload_last',
    'ended',
    'projection',
    'os_detection',
    'web_detection'
  ])
  assert.equal(steps[2].badge, '排队 2.0 秒')
  assert.equal(steps[4].badge, '3 批')
  assert.equal(steps[5].badge, '耗时 1 分 2 秒')
  assert.equal(steps[6].badge, '耗时 2.5 秒')

  // Respects web permission toggle
  const withoutWeb = buildTaskTimeline(task, exec, { formatTime: v => `T+${v}`, canReadWeb: false })
  assert.equal(withoutWeb.some(s => s.key === 'web_detection'), false)
})

test('buildTaskTimeline handles queued, running, and failed states gracefully', () => {
  i18n.global.locale.value = 'zh-CN'
  const queued = buildTaskTimeline({
    task_kind: 'ip',
    task_create_time: 1000,
    task_status: 'pending',
    task_target: ['192.0.2.1']
  }, { status: 'pending' }, { formatTime: v => `T+${v}`, nowMs: 11000 })
  assert.deepEqual(queued.map(s => s.key), ['created', 'queued'])
  assert.equal(queued[1].state, 'active')

  const failed = buildTaskTimeline({
    task_kind: 'ip',
    task_create_time: 1000,
    task_start_time: 2000,
    task_end_time: 12000,
    task_status: 'failed',
    failure_reason: 'scanner_timeout'
  }, {
    status: 'failed',
    task_start_time: 2000,
    task_end_time: 12000,
    failure_reason: 'scanner_timeout'
  }, { formatTime: v => `T+${v}` })
  assert.equal(failed.at(-1).state, 'error')
  assert.equal(failed.at(-1).detail, 'scanner_timeout')
})
