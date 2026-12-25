import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { tr } from '../i18n/index.js'
import {
  buildRestoreExampleCommands,
  clusterHealthClass,
  esJobOperationInfo,
  esJobStatusInfo,
  formatBytes,
  formatDurationMs,
  formatSlmRetention,
  previewRenamedIndex,
  recoveryStageInfo,
  restoreModeSourceLabel,
  restoreModeStrategyLabel,
  slmOperationModeInfo,
  slmPolicyIndicesList,
  slmSchedulePresets,
  snapshotStateInfo
} from './elasticsearchBackup.js'

test('formats snapshot states, job statuses, sizes and durations consistently', () => {
  assert.equal(snapshotStateInfo('SUCCESS').class, 'badge-success')
  assert.equal(snapshotStateInfo('PARTIAL').class, 'badge-warning')
  assert.equal(snapshotStateInfo('FAILED').class, 'badge-error')
  assert.equal(esJobOperationInfo('snapshot').class, 'badge-primary')
  assert.equal(esJobOperationInfo('verify').class, 'badge-info')
  assert.equal(esJobOperationInfo('restore').class, 'badge-warning')
  assert.equal(esJobOperationInfo('slm_upsert').class, 'badge-secondary')
  assert.equal(esJobOperationInfo('slm_execute').class, 'badge-primary')
  assert.equal(esJobOperationInfo('slm_start').class, 'badge-success')
  assert.equal(esJobOperationInfo('slm_stop').class, 'badge-warning')
  assert.equal(esJobOperationInfo('slm_execute_retention').class, 'badge-accent')
  assert.equal(esJobStatusInfo('submitted').class, 'badge-info')
  assert.equal(esJobStatusInfo('succeeded').class, 'badge-success')
  assert.equal(slmOperationModeInfo('RUNNING').class, 'badge-success')
  assert.equal(slmOperationModeInfo('STOPPED').class, 'badge-error')
  assert.equal(slmOperationModeInfo('STOPPING').class, 'badge-warning')
  assert.match(formatSlmRetention({ expire_after: '30d', min_count: 5, max_count: 50 }), /30d/)
  assert.equal(formatSlmRetention(null), tr('未配置自动清理'))
  assert.deepEqual(slmPolicyIndicesList({ config: { indices: ['idx-a', 'idx-b'] } }), ['idx-a', 'idx-b'])
  assert.deepEqual(slmPolicyIndicesList({ config: { indices: 'idx-a, idx-b' } }), ['idx-a', 'idx-b'])
  assert.equal(slmSchedulePresets().length, 4)
  assert.equal(recoveryStageInfo('DONE').class, 'badge-success')
  assert.equal(recoveryStageInfo('INDEX').class, 'badge-info')
  assert.equal(clusterHealthClass('green'), 'badge-success')
  assert.equal(clusterHealthClass('yellow'), 'badge-warning')
  assert.equal(clusterHealthClass('red'), 'badge-error')
  assert.ok(restoreModeStrategyLabel('close_and_restore').length > 0)
  assert.ok(restoreModeStrategyLabel('rename_restore').length > 0)
  assert.equal(
    previewRenamedIndex('network-mapping-endpoints-current-v3', '(.+)', 'restored-$1'),
    'restored-network-mapping-endpoints-current-v3'
  )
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

test('ElasticsearchBackupManagement view uses daisyUI v5 tabs, supports repo selection & SLM, and forbids deletion', () => {
  const view = readFileSync(new URL('../views/ElasticsearchBackupManagement.vue', import.meta.url), 'utf8')
  assert.ok(view.includes('tabs tabs-border'), 'uses daisyUI v5 tabs-border')
  assert.ok(!view.includes('tabs-bordered'), 'must not use deprecated daisyUI v4 tabs-bordered')
  assert.ok(view.includes('v-model="snapshotForm.repository"'), 'allows selecting target repository when creating snapshot')
  assert.ok(view.includes('/api/admin/backups/elasticsearch/slm/policies/'), 'supports SLM policy management')
  assert.ok(!view.includes('http.delete('), 'never issues DELETE requests from ES backup view')
})
