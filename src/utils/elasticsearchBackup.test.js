import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildRestoreExampleCommands,
  esJobOperationInfo,
  esJobStatusInfo,
  formatBytes,
  formatDurationMs,
  restoreModeSourceLabel,
  snapshotStateInfo
} from './elasticsearchBackup.js'

test('formats snapshot states, job statuses, sizes and durations consistently', () => {
  assert.equal(snapshotStateInfo('SUCCESS').class, 'badge-success')
  assert.equal(snapshotStateInfo('PARTIAL').class, 'badge-warning')
  assert.equal(snapshotStateInfo('FAILED').class, 'badge-error')
  assert.equal(esJobOperationInfo('snapshot').class, 'badge-primary')
  assert.equal(esJobOperationInfo('verify').class, 'badge-info')
  assert.equal(esJobStatusInfo('submitted').class, 'badge-info')
  assert.equal(esJobStatusInfo('succeeded').class, 'badge-success')
  assert.equal(formatBytes(0), '0 B')
  assert.equal(formatBytes(2048), '2.0 KiB')
  assert.equal(formatDurationMs(500), '500 ms')
  assert.match(formatDurationMs(65_000), /1/)
})

test('maps all five restore mode sources to readable labels', () => {
  for (const source of ['cli_arg', 'config', 'env', 'web', 'cli_manage', 'cli']) {
    assert.ok(restoreModeSourceLabel(source).length > 0, source)
  }
})

test('builds restore example commands without any snapshot deletion command', () => {
  const script = buildRestoreExampleCommands('https://es.internal:9200', 'prod_repo', 'snap-20261224', [
    'network-mapping-endpoints-current-v3'
  ])
  assert.match(script, /\/_snapshot\/prod_repo\/snap-20261224\/_restore/)
  assert.doesNotMatch(script, /DELETE .*\/_snapshot\//)
})
