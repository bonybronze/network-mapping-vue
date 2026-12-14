import assert from 'node:assert/strict'
import test from 'node:test'
import { scannerStatus } from './scannerStatus.js'
import { i18n } from '../i18n/index.js'

test('stopped scanners stay distinct from expired heartbeats and maintenance', () => {
  const stopped = { is_enable: true, is_online: false, runtime_state: 'stopping', last_seen_at: new Date().toISOString() }
  assert.equal(scannerStatus(stopped).key, 'stopped')
  assert.equal(scannerStatus(stopped, { phase: 'active' }).key, 'stopped')
  assert.equal(scannerStatus({ ...stopped, runtime_state: 'idle' }).key, 'offline')
  assert.equal(scannerStatus({ ...stopped, is_enable: false }).key, 'pending')
  assert.equal(scannerStatus({ ...stopped, runtime_state: 'idle', is_online: true }).key, 'online')
})

test('online and maintenance labels follow the current locale', () => {
  i18n.global.locale.value = 'en'
  const scanner = { is_enable: true, is_online: true, runtime_state: 'scanning', current_task_id: 'task' }
  assert.equal(scannerStatus(scanner).text, 'Scanning')
  assert.equal(scannerStatus(scanner, { phase: 'active' }).key, 'maintenance-scanning')
  assert.equal(scannerStatus({ ...scanner, current_task_id: null }, { phase: 'active' }).key, 'maintenance')
  assert.equal(scannerStatus({ ...scanner, runtime_state: 'stopping' }).text, 'Stopped')
  i18n.global.locale.value = 'zh-CN'
  assert.equal(scannerStatus({ ...scanner, runtime_state: 'stopping' }).text, '已停止')
})
