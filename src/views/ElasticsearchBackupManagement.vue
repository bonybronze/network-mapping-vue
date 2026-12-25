<script setup>
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useResourceEvents } from '@/composables/useResourceEvents'
import { tr } from '../i18n/index.js'
import { formatDateTime as formatSystemDateTime } from '../i18n/time.js'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EmptyState from '@/components/EmptyState.vue'
import http from '@/utils/http'
import {
  buildRestoreExampleCommands,
  clusterHealthClass,
  esJobOperationInfo,
  esJobStatusInfo,
  formatBytes,
  formatDurationMs,
  formatDurationSeconds,
  formatSlmRetention,
  previewRenamedIndex,
  recoveryStageInfo,
  restoreModeSourceLabel,
  restoreModeStrategyLabel,
  slmOperationModeInfo,
  slmPolicyIndicesList,
  slmSchedulePresets,
  snapshotStateInfo
} from '@/utils/elasticsearchBackup.js'

const formFieldId = useId()
const confirmDialog = ref(null)
const createSnapshotDialog = ref(null)
const detailDialog = ref(null)
const restoreDialog = ref(null)
const recoveryDialog = ref(null)
const slmPolicyDialog = ref(null)
const slmDetailDialog = ref(null)
const guideDialog = ref(null)

const activeTab = ref('snapshots')

const alerts = ref([])
const loading = ref(false)
const snapshotsLoading = ref(false)
const detailLoading = ref(false)
const historyLoading = ref(false)
const submitting = ref(false)
const slmSubmitting = ref(false)
const clusterIndicesLoading = ref(false)
const restoreSubmitting = ref(false)
const onlineRestoreSubmitting = ref(false)
const onlineRestoreLoadingIndices = ref(false)
const recoveryLoading = ref(false)
const initialLoadFailed = ref(false)

const summary = ref({
  available: false,
  blockedByRestoreMode: false,
  canOnlineRestore: false,
  canCreateSnapshot: false,
  deleteAllowed: false,
  slmDeleteAllowed: false,
  message: '',
  restoreMode: {
    active: false,
    startupLocked: false,
    startupSource: null,
    runtimeEnabled: false,
    effectiveSources: [],
    source: 'none',
    reason: '',
    startedAt: null,
    startedByName: null,
    updatedAt: null,
    revision: 0
  },
  elasticsearch: {
    url: '',
    expectedVersion: '',
    serverVersion: null,
    connected: false,
    readReady: false,
    managedIndices: []
  },
  repositories: [],
  runningSnapshots: [],
  slmAvailable: false,
  slmStatus: null,
  slmStats: null,
  slmPolicies: []
})

const selectedRepository = ref('')
const snapshots = ref([])
const snapshotFilter = ref('')
const snapshotStateFilter = ref('all')
const selectedSnapshotDetail = ref(null)
const jobs = ref([])
const historyItems = ref([])
const historyTotal = ref(0)
const historyOffset = ref(0)
const HISTORY_PAGE_SIZE = 10

const clusterIndices = ref([])
const snapshotIndexSearch = ref('')
const slmIndexSearch = ref('')
const slmCustomPattern = ref('')
const selectedSlmPolicy = ref(null)
const slmFormMode = ref('create')

const restoreReason = ref('')
const snapshotForm = ref({
  repository: '',
  snapshotName: '',
  scope: 'managed',
  selectedIndices: [],
  includeGlobalState: false,
  remark: ''
})

const slmForm = ref({
  policyId: '',
  repository: '',
  snapshotName: '<nm-daily-{now/d}>',
  schedule: '0 30 2 * * ?',
  scope: 'managed',
  selectedIndices: [],
  ignoreUnavailable: true,
  includeGlobalState: false,
  partial: false,
  retentionEnabled: true,
  expireAfter: '30d',
  minCount: 7,
  maxCount: 60,
  remark: ''
})

// Online restore modal state (only two modes: close_and_restore | rename_restore)
const restoreTarget = ref(null)
const restoreSnapshotIndices = ref([])
const restoreIndexSearch = ref('')
const onlineRestoreForm = ref({
  mode: 'rename_restore',
  scope: 'managed',
  selectedIndices: [],
  renamePrefix: 'restored-',
  customRename: false,
  renamePattern: '(.+)',
  renameReplacement: 'restored-$1',
  includeAliases: false,
  remark: ''
})

// Recovery status details modal state
const recoveryData = ref(null)
const recoveryError = ref('')
const recoveryIndicesFilter = ref('')
const recoverySnapshotOnly = ref(true)
const recoveryActiveOnly = ref(false)
const recoveryAutoRefresh = ref(false)
const expandedRecoveryIndices = ref(new Set())
let recoveryTimer = null

const restoreMode = computed(() => summary.value.restoreMode || {})
const restoreActive = computed(() => Boolean(restoreMode.value.active))
const activeRepositoryObj = computed(() => (
  (summary.value.repositories || []).find((repo) => repo.name === selectedRepository.value) || null
))
const latestSuccessSnapshot = computed(() => (
  snapshots.value.find((item) => item.state === 'SUCCESS') || null
))
const filteredSnapshots = computed(() => {
  const keyword = snapshotFilter.value.trim().toLowerCase()
  return snapshots.value.filter((item) => {
    if (snapshotStateFilter.value !== 'all' && item.state !== snapshotStateFilter.value) {
      return false
    }
    if (!keyword) return true
    const remark = String(item.metadata?.remark || '').toLowerCase()
    return (
      String(item.snapshot || '').toLowerCase().includes(keyword)
      || String(item.uuid || '').toLowerCase().includes(keyword)
      || remark.includes(keyword)
    )
  })
})
const failedJobsCount = computed(() => jobs.value.filter((job) => job.status === 'failed').length)
const slmPolicies = computed(() => summary.value.slmPolicies || [])
const slmOperationMode = computed(() => String(summary.value.slmStatus?.operationMode || '').toUpperCase())
const slmSchedulePresetList = computed(() => slmSchedulePresets())
const filteredSnapshotClusterIndices = computed(() => {
  const kw = snapshotIndexSearch.value.trim().toLowerCase()
  return clusterIndices.value.filter((item) => !kw || item.name.toLowerCase().includes(kw))
})
const filteredSlmClusterIndices = computed(() => {
  const kw = slmIndexSearch.value.trim().toLowerCase()
  return clusterIndices.value.filter((item) => !kw || item.name.toLowerCase().includes(kw))
})
const slmCustomOnlyPatterns = computed(() => {
  const known = new Set(clusterIndices.value.map((item) => item.name))
  return slmForm.value.selectedIndices.filter((name) => !known.has(name))
})
const historyPage = computed(() => Math.floor(historyOffset.value / HISTORY_PAGE_SIZE) + 1)
const historyPages = computed(() => Math.max(1, Math.ceil(historyTotal.value / HISTORY_PAGE_SIZE)))
const effectiveSourceText = computed(() => {
  const sources = restoreMode.value.effectiveSources || []
  if (!sources.length) return tr('未开启')
  return sources.map((item) => restoreModeSourceLabel(item)).join(' + ')
})
const detailRestoreCommands = computed(() => {
  if (!selectedSnapshotDetail.value) return ''
  return buildRestoreExampleCommands(
    summary.value.elasticsearch?.url,
    selectedSnapshotDetail.value.repository,
    selectedSnapshotDetail.value.snapshot,
    summary.value.elasticsearch?.managedIndices || []
  )
})

const filteredRestoreIndices = computed(() => {
  const kw = restoreIndexSearch.value.trim().toLowerCase()
  return restoreSnapshotIndices.value.filter((item) => (
    !kw || item.name.toLowerCase().includes(kw)
  ))
})

const effectiveRenamePattern = computed(() => (
  onlineRestoreForm.value.customRename ? onlineRestoreForm.value.renamePattern.trim() : '(.+)'
))
const effectiveRenameReplacement = computed(() => (
  onlineRestoreForm.value.customRename
    ? onlineRestoreForm.value.renameReplacement.trim()
    : `${onlineRestoreForm.value.renamePrefix.trim()}$1`
))

const renamePreviewSamples = computed(() => {
  if (onlineRestoreForm.value.mode !== 'rename_restore') return []
  const sourceList = onlineRestoreForm.value.scope === 'selected'
    ? onlineRestoreForm.value.selectedIndices
    : restoreSnapshotIndices.value
        .filter((item) => item.managed && !item.isDataStreamBacking)
        .map((item) => item.name)
  return sourceList.slice(0, 5).map((name) => ({
    original: name,
    renamed: previewRenamedIndex(name, effectiveRenamePattern.value, effectiveRenameReplacement.value)
  }))
})

watch(
  () => onlineRestoreForm.value.mode,
  (mode) => {
    if (mode === 'close_and_restore') {
      onlineRestoreForm.value.selectedIndices = onlineRestoreForm.value.selectedIndices.filter(
        (name) => !name.startsWith('.ds-')
      )
    }
  }
)

watch(recoveryAutoRefresh, (enabled) => {
  stopRecoveryTimer()
  if (enabled) {
    recoveryTimer = setInterval(() => {
      if (!recoveryLoading.value && recoveryDialog.value?.open) {
        loadRecoveryStatus({ silent: true })
      }
    }, 3000)
  }
})

function stopRecoveryTimer() {
  if (recoveryTimer) {
    clearInterval(recoveryTimer)
    recoveryTimer = null
  }
}

function pushAlert(type, title, description = '', timeout = 7000) {
  alerts.value.unshift({ id: crypto.randomUUID(), type, title, description, timeout })
}

function closeAlert(id) {
  alerts.value = alerts.value.filter((alert) => alert.id !== id)
}

function apiMessage(error, fallback) {
  if (error?.response?.status === 403) return tr('仅管理员可以执行此操作。')
  return error?.response?.data?.message || fallback
}

function formatTime(value) {
  if (!value) return '--'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '--' : formatSystemDateTime(date)
}

function formatMillis(value) {
  const ms = Number(value)
  if (!Number.isFinite(ms) || ms <= 0) return '--'
  return formatSystemDateTime(new Date(ms))
}

function isRestorableSnapshot(item) {
  return item && ['SUCCESS', 'PARTIAL'].includes(item.state)
}

let disposed = false

async function loadSummaryAndJobs({ silent = false } = {}) {
  if (loading.value) return
  loading.value = true
  try {
    const [summaryRes, jobsRes] = await Promise.all([
      http.get('/api/admin/backups/elasticsearch/summary'),
      http.get('/api/admin/backups/elasticsearch/jobs', { params: { page: 1, page_size: 20 } })
    ])
    if (disposed) return
    summary.value = summaryRes.data || summary.value
    jobs.value = jobsRes.data?.items || []
    initialLoadFailed.value = false

    const repos = summary.value.repositories || []
    if (!summary.value.available) {
      snapshots.value = []
      if (!repos.some((r) => r.name === selectedRepository.value)) {
        selectedRepository.value = ''
      }
    } else if (repos.length > 0) {
      if (!repos.some((r) => r.name === selectedRepository.value)) {
        selectedRepository.value = repos[0].name
      }
      await loadSnapshots(selectedRepository.value, { silent: true })
    } else {
      selectedRepository.value = ''
      snapshots.value = []
    }
  } catch (error) {
    if (disposed) return
    console.error('load elasticsearch backup summary failed', error)
    initialLoadFailed.value = true
    if (!silent) pushAlert('error', tr('Elasticsearch 备份信息加载失败'), apiMessage(error, tr('请检查服务器和数据库状态。')))
  } finally {
    loading.value = false
  }
}

async function loadSnapshots(repository, { silent = false } = {}) {
  if (!repository) {
    snapshots.value = []
    return
  }
  snapshotsLoading.value = true
  try {
    const response = await http.get(`/api/admin/backups/elasticsearch/repositories/${encodeURIComponent(repository)}/snapshots`)
    if (disposed) return
    snapshots.value = response.data?.items || []
  } catch (error) {
    if (disposed) return
    console.error('load elasticsearch snapshots failed', error)
    snapshots.value = []
    if (!silent) pushAlert('error', tr('快照列表加载失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    snapshotsLoading.value = false
  }
}

async function loadRestoreHistory(offset = 0) {
  historyLoading.value = true
  try {
    const response = await http.get('/api/admin/backups/elasticsearch/restore-mode/history', {
      params: { limit: HISTORY_PAGE_SIZE, offset }
    })
    if (disposed) return
    const data = response.data?.data || {}
    historyItems.value = Array.isArray(data.items) ? data.items : []
    historyTotal.value = Number(data.total) || 0
    historyOffset.value = offset
  } catch (error) {
    if (disposed) return
    console.error('load restore mode history failed', error)
  } finally {
    historyLoading.value = false
  }
}

async function refreshAll() {
  await Promise.all([loadSummaryAndJobs(), loadRestoreHistory(historyOffset.value)])
}

async function selectRepository(repoName) {
  selectedRepository.value = repoName
  await loadSnapshots(repoName)
}

async function openSnapshotDetail(snapshot) {
  selectedSnapshotDetail.value = null
  detailLoading.value = true
  detailDialog.value?.showModal()
  try {
    const response = await http.get(
      `/api/admin/backups/elasticsearch/repositories/${encodeURIComponent(snapshot.repository)}/snapshots/${encodeURIComponent(snapshot.snapshot)}`
    )
    if (disposed) return
    selectedSnapshotDetail.value = response.data?.data || null
  } catch (error) {
    if (disposed) return
    console.error('load snapshot detail failed', error)
    detailDialog.value?.close()
    pushAlert('error', tr('快照明细加载失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    detailLoading.value = false
  }
}

async function openOnlineRestoreDialog(snapshot) {
  if (!restoreActive.value) {
    pushAlert('warning', tr('需先进入 ES 备份恢复模式'), tr('执行在线恢复前必须先进入 Elasticsearch 备份恢复模式。'))
    return
  }
  if (!isRestorableSnapshot(snapshot)) {
    pushAlert('warning', tr('当前快照不可恢复'), tr('仅允许恢复状态为成功或部分成功的快照。'))
    return
  }
  detailDialog.value?.close()
  restoreTarget.value = { repository: snapshot.repository, snapshot: snapshot.snapshot, state: snapshot.state }
  restoreIndexSearch.value = ''
  const defaultPrefix = `restored-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-`
  onlineRestoreForm.value = {
    mode: 'rename_restore',
    scope: 'managed',
    selectedIndices: [],
    renamePrefix: defaultPrefix,
    customRename: false,
    renamePattern: '(.+)',
    renameReplacement: `${defaultPrefix}$1`,
    includeAliases: false,
    remark: ''
  }
  restoreSnapshotIndices.value = []
  onlineRestoreLoadingIndices.value = true
  restoreDialog.value?.showModal()
  try {
    const response = await http.get(
      `/api/admin/backups/elasticsearch/repositories/${encodeURIComponent(snapshot.repository)}/snapshots/${encodeURIComponent(snapshot.snapshot)}`
    )
    if (disposed) return
    const detail = response.data?.data
    const managedSet = new Set()
    for (const cov of detail?.managedCoverage || []) {
      for (const name of cov.matchedNames || []) managedSet.add(name)
    }
    const items = (detail?.indices || []).map((name) => ({
      name,
      managed: managedSet.has(name),
      isDataStreamBacking: name.startsWith('.ds-')
    }))
    restoreSnapshotIndices.value = items
    onlineRestoreForm.value.selectedIndices = items
      .filter((item) => item.managed && !item.isDataStreamBacking)
      .map((item) => item.name)
  } catch (error) {
    if (disposed) return
    console.error('load snapshot indices for restore failed', error)
    pushAlert('error', tr('读取快照索引清单失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    onlineRestoreLoadingIndices.value = false
  }
}

function toggleRestoreIndex(name) {
  const list = onlineRestoreForm.value.selectedIndices
  const idx = list.indexOf(name)
  if (idx >= 0) list.splice(idx, 1)
  else list.push(name)
}

function selectManagedRestoreIndices() {
  onlineRestoreForm.value.selectedIndices = restoreSnapshotIndices.value
    .filter((item) => item.managed && (onlineRestoreForm.value.mode === 'rename_restore' || !item.isDataStreamBacking))
    .map((item) => item.name)
}

function clearSelectedRestoreIndices() {
  onlineRestoreForm.value.selectedIndices = []
}

async function submitOnlineRestore() {
  if (onlineRestoreSubmitting.value || !restoreTarget.value) return
  if (!restoreActive.value) {
    pushAlert('warning', tr('需先进入 ES 备份恢复模式'), tr('执行在线恢复前必须先进入 Elasticsearch 备份恢复模式。'))
    return
  }
  const form = onlineRestoreForm.value
  if (form.scope === 'selected' && form.selectedIndices.length === 0) {
    pushAlert('warning', tr('请至少选择一个要恢复的索引'))
    return
  }
  if (form.mode === 'rename_restore') {
    if (!effectiveRenamePattern.value || !effectiveRenameReplacement.value) {
      pushAlert('warning', tr('请填写完整的重命名规则'))
      return
    }
  }
  const modeText = restoreModeStrategyLabel(form.mode)
  const confirmMessage = form.mode === 'close_and_restore'
    ? tr('确认以「{0}」方式从快照 {1} 恢复吗？系统将先关闭同名已打开的常规索引再执行原位恢复。', [modeText, restoreTarget.value.snapshot])
    : tr('确认以「{0}」方式从快照 {1} 恢复吗？系统不会关闭或覆盖现有索引，将按重命名规则创建新索引。', [modeText, restoreTarget.value.snapshot])
  if (!await confirmDialog.value.ask({
    message: confirmMessage,
    confirmText: tr('确认开始恢复'),
    danger: form.mode === 'close_and_restore'
  })) return

  onlineRestoreSubmitting.value = true
  try {
    const payload = {
      mode: form.mode,
      scope: form.scope,
      indices: form.scope === 'selected' ? form.selectedIndices : [],
      includeAliases: form.includeAliases,
      remark: form.remark.trim() || null
    }
    if (form.mode === 'rename_restore') {
      payload.renamePattern = effectiveRenamePattern.value
      payload.renameReplacement = effectiveRenameReplacement.value
    }
    const response = await http.post(
      `/api/admin/backups/elasticsearch/repositories/${encodeURIComponent(restoreTarget.value.repository)}/snapshots/${encodeURIComponent(restoreTarget.value.snapshot)}/restore`,
      payload
    )
    restoreDialog.value?.close()
    const restoredIndices = response.data?.restoredIndices || []
    const skipped = response.data?.skippedDataStreamIndices || []
    const extra = skipped.length > 0
      ? tr('（已跳过 {0} 个数据流底层索引，数据流索引请使用重命名恢复）', [skipped.length])
      : ''
    pushAlert(
      'success',
      tr('在线恢复任务已提交'),
      `${response.data?.message || ''}${extra}`,
      8000
    )
    await loadSummaryAndJobs({ silent: true })
    openRecoveryDialog({ indices: restoredIndices, autoRefresh: true })
  } catch (error) {
    console.error('submit online restore failed', error)
    pushAlert('error', tr('在线恢复提交失败'), apiMessage(error, tr('请检查目标索引状态与重命名规则。')))
  } finally {
    onlineRestoreSubmitting.value = false
  }
}

async function openRecoveryDialog({ indices = [], autoRefresh = false } = {}) {
  recoveryIndicesFilter.value = Array.isArray(indices) ? indices.join(',') : String(indices || '')
  recoverySnapshotOnly.value = true
  recoveryActiveOnly.value = false
  expandedRecoveryIndices.value = new Set()
  recoveryDialog.value?.showModal()
  await loadRecoveryStatus()
  recoveryAutoRefresh.value = autoRefresh
}

function closeRecoveryDialog() {
  recoveryAutoRefresh.value = false
  stopRecoveryTimer()
}

async function loadRecoveryStatus({ silent = false } = {}) {
  if (recoveryLoading.value) return
  recoveryLoading.value = true
  recoveryError.value = ''
  try {
    const params = {
      snapshot_only: recoverySnapshotOnly.value,
      active_only: recoveryActiveOnly.value
    }
    if (recoveryIndicesFilter.value.trim()) {
      params.indices = recoveryIndicesFilter.value.trim()
    }
    const response = await http.get('/api/admin/backups/elasticsearch/recovery', { params })
    if (disposed) return
    recoveryData.value = response.data?.data || null
    if (recoveryData.value?.summary?.activeShards === 0 && recoveryAutoRefresh.value) {
      recoveryAutoRefresh.value = false
    }
  } catch (error) {
    if (disposed) return
    console.error('load recovery status failed', error)
    recoveryError.value = apiMessage(error, tr('无法读取恢复状态明细，请稍后重试。'))
    if (!silent) pushAlert('error', tr('恢复状态明细加载失败'), recoveryError.value)
  } finally {
    recoveryLoading.value = false
  }
}

function toggleRecoveryIndex(indexName) {
  const next = new Set(expandedRecoveryIndices.value)
  if (next.has(indexName)) next.delete(indexName)
  else next.add(indexName)
  expandedRecoveryIndices.value = next
}

async function loadClusterIndices({ force = false } = {}) {
  if (clusterIndicesLoading.value) return
  if (!force && clusterIndices.value.length > 0) return
  clusterIndicesLoading.value = true
  try {
    const response = await http.get('/api/admin/backups/elasticsearch/indices')
    if (disposed) return
    clusterIndices.value = response.data?.items || []
  } catch (error) {
    if (disposed) return
    console.error('load cluster indices failed', error)
    pushAlert('error', tr('读取集群索引列表失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    clusterIndicesLoading.value = false
  }
}

watch(
  () => snapshotForm.value.scope,
  (scope) => {
    if (scope === 'selected') {
      loadClusterIndices()
    }
  }
)

watch(
  () => slmForm.value.scope,
  (scope) => {
    if (scope === 'selected') {
      loadClusterIndices()
    }
  }
)

function openCreateSnapshotDialog() {
  const repos = summary.value.repositories || []
  if (repos.length === 0 || restoreActive.value) return
  snapshotIndexSearch.value = ''
  snapshotForm.value = {
    repository: selectedRepository.value || repos[0].name,
    snapshotName: '',
    scope: 'managed',
    selectedIndices: [],
    includeGlobalState: false,
    remark: ''
  }
  createSnapshotDialog.value?.showModal()
}

function toggleSnapshotIndex(name) {
  const list = snapshotForm.value.selectedIndices
  const idx = list.indexOf(name)
  if (idx >= 0) list.splice(idx, 1)
  else list.push(name)
}

function selectManagedSnapshotIndices() {
  snapshotForm.value.selectedIndices = clusterIndices.value
    .filter((item) => item.managed)
    .map((item) => item.name)
}

function selectAllFilteredSnapshotIndices() {
  const set = new Set(snapshotForm.value.selectedIndices)
  for (const item of filteredSnapshotClusterIndices.value) set.add(item.name)
  snapshotForm.value.selectedIndices = Array.from(set)
}

function clearSelectedSnapshotIndices() {
  snapshotForm.value.selectedIndices = []
}

async function submitCreateSnapshot() {
  if (submitting.value || restoreActive.value) return
  const targetRepo = snapshotForm.value.repository || selectedRepository.value
  if (!targetRepo) {
    pushAlert('warning', tr('请选择目标仓库'))
    return
  }
  if (snapshotForm.value.scope === 'selected' && snapshotForm.value.selectedIndices.length === 0) {
    pushAlert('warning', tr('请至少选择一个要备份的索引或数据流'))
    return
  }
  submitting.value = true
  try {
    const response = await http.post(
      `/api/admin/backups/elasticsearch/repositories/${encodeURIComponent(targetRepo)}/snapshots`,
      {
        snapshotName: snapshotForm.value.snapshotName.trim() || null,
        scope: snapshotForm.value.scope,
        indices: snapshotForm.value.scope === 'selected' ? snapshotForm.value.selectedIndices : [],
        includeGlobalState: snapshotForm.value.includeGlobalState,
        remark: snapshotForm.value.remark.trim() || null
      }
    )
    createSnapshotDialog.value?.close()
    selectedRepository.value = targetRepo
    pushAlert(
      'success',
      tr('快照任务已提交'),
      tr('快照 {0} 已提交至仓库 {1} 后台执行。', [response.data?.snapshotName || '', targetRepo]),
      6000
    )
    await loadSummaryAndJobs({ silent: true })
  } catch (error) {
    console.error('create snapshot failed', error)
    pushAlert('error', tr('创建快照失败'), apiMessage(error, tr('请检查仓库权限与集群状态。')))
  } finally {
    submitting.value = false
  }
}

function openCreateSlmPolicyDialog() {
  const repos = summary.value.repositories || []
  if (restoreActive.value || repos.length === 0) return
  slmFormMode.value = 'create'
  slmIndexSearch.value = ''
  slmCustomPattern.value = ''
  slmForm.value = {
    policyId: '',
    repository: selectedRepository.value || repos[0].name,
    snapshotName: '<nm-daily-{now/d}>',
    schedule: '0 30 2 * * ?',
    scope: 'managed',
    selectedIndices: [],
    ignoreUnavailable: true,
    includeGlobalState: false,
    partial: false,
    retentionEnabled: true,
    expireAfter: '30d',
    minCount: 7,
    maxCount: 60,
    remark: ''
  }
  slmPolicyDialog.value?.showModal()
}

function openEditSlmPolicyDialog(policy) {
  if (!policy || restoreActive.value) return
  slmDetailDialog.value?.close()
  slmFormMode.value = 'edit'
  slmIndexSearch.value = ''
  slmCustomPattern.value = ''
  const indices = slmPolicyIndicesList(policy)
  const managedPatterns = summary.value.elasticsearch?.managedIndices || []
  let scope = 'selected'
  if (indices.length === 0 || (indices.length === 1 && indices[0] === '*')) {
    scope = 'all'
  } else if (
    managedPatterns.length > 0
    && indices.length === managedPatterns.length
    && managedPatterns.every((pattern) => indices.includes(pattern))
  ) {
    scope = 'managed'
  }
  const retention = policy.retention && typeof policy.retention === 'object' ? policy.retention : null
  const hasRetention = Boolean(
    retention && (retention.expire_after || retention.min_count != null || retention.max_count != null)
  )
  slmForm.value = {
    policyId: policy.name || '',
    repository: policy.repository || selectedRepository.value || (summary.value.repositories?.[0]?.name || ''),
    snapshotName: policy.snapshotName || '<nm-daily-{now/d}>',
    schedule: policy.schedule || '0 30 2 * * ?',
    scope,
    selectedIndices: scope === 'selected' ? [...indices] : [],
    ignoreUnavailable: policy.config?.ignore_unavailable ?? true,
    includeGlobalState: policy.config?.include_global_state ?? false,
    partial: policy.config?.partial ?? false,
    retentionEnabled: hasRetention,
    expireAfter: retention?.expire_after || '',
    minCount: retention?.min_count ?? '',
    maxCount: retention?.max_count ?? '',
    remark: policy.config?.metadata?.remark || ''
  }
  if (scope === 'selected') {
    loadClusterIndices()
  }
  slmPolicyDialog.value?.showModal()
}

function openSlmDetail(policy) {
  selectedSlmPolicy.value = policy
  slmDetailDialog.value?.showModal()
}

function toggleSlmIndex(name) {
  const list = slmForm.value.selectedIndices
  const idx = list.indexOf(name)
  if (idx >= 0) list.splice(idx, 1)
  else list.push(name)
}

function addSlmCustomPattern() {
  const pattern = slmCustomPattern.value.trim()
  if (!pattern) return
  if (!slmForm.value.selectedIndices.includes(pattern)) {
    slmForm.value.selectedIndices.push(pattern)
  }
  slmCustomPattern.value = ''
}

function selectManagedSlmIndices() {
  slmForm.value.selectedIndices = clusterIndices.value
    .filter((item) => item.managed)
    .map((item) => item.name)
}

function clearSelectedSlmIndices() {
  slmForm.value.selectedIndices = []
}

async function submitSlmPolicy() {
  if (slmSubmitting.value || restoreActive.value) return
  const form = slmForm.value
  const policyId = form.policyId.trim()
  if (!policyId) {
    pushAlert('warning', tr('请填写 SLM 策略名称'))
    return
  }
  if (!form.repository) {
    pushAlert('warning', tr('请选择目标仓库'))
    return
  }
  if (!form.snapshotName.trim()) {
    pushAlert('warning', tr('请填写快照名称模板'))
    return
  }
  if (!form.schedule.trim()) {
    pushAlert('warning', tr('请填写调度计划 (Cron)'))
    return
  }
  if (form.scope === 'selected' && form.selectedIndices.length === 0) {
    pushAlert('warning', tr('请至少选择一个索引或添加一个通配符模式'))
    return
  }

  const parseOptionalInt = (value) => {
    if (value === '' || value === null || value === undefined) return null
    const parsed = Number(value)
    return Number.isInteger(parsed) ? parsed : NaN
  }
  const minCount = form.retentionEnabled ? parseOptionalInt(form.minCount) : null
  const maxCount = form.retentionEnabled ? parseOptionalInt(form.maxCount) : null
  if (Number.isNaN(minCount) || Number.isNaN(maxCount)) {
    pushAlert('warning', tr('最少/最多保留数量必须为正整数'))
    return
  }

  const payload = {
    repository: form.repository,
    snapshotName: form.snapshotName.trim(),
    schedule: form.schedule.trim(),
    scope: form.scope,
    indices: form.scope === 'selected' ? form.selectedIndices : [],
    ignoreUnavailable: form.ignoreUnavailable,
    includeGlobalState: form.includeGlobalState,
    partial: form.partial,
    retentionEnabled: form.retentionEnabled,
    expireAfter: form.retentionEnabled && form.expireAfter.trim() ? form.expireAfter.trim() : null,
    minCount,
    maxCount,
    remark: form.remark.trim() || null
  }

  slmSubmitting.value = true
  try {
    const response = await http.put(
      `/api/admin/backups/elasticsearch/slm/policies/${encodeURIComponent(policyId)}`,
      payload
    )
    slmPolicyDialog.value?.close()
    pushAlert('success', response.data?.message || tr('SLM 策略已保存'), '', 6000)
    await loadSummaryAndJobs({ silent: true })
  } catch (error) {
    console.error('save slm policy failed', error)
    pushAlert('error', tr('保存 SLM 策略失败'), apiMessage(error, tr('请检查策略参数格式与集群权限。')))
  } finally {
    slmSubmitting.value = false
  }
}

async function executeSlmPolicy(policy) {
  if (slmSubmitting.value || restoreActive.value || !policy?.name) return
  if (!await confirmDialog.value.ask({
    message: tr('确认立即手动触发 SLM 策略 {0} 创建一次快照吗？', [policy.name]),
    confirmText: tr('立即执行')
  })) return
  slmSubmitting.value = true
  try {
    const response = await http.post(
      `/api/admin/backups/elasticsearch/slm/policies/${encodeURIComponent(policy.name)}/execute`
    )
    slmDetailDialog.value?.close()
    const snap = response.data?.snapshotName
    pushAlert(
      'success',
      tr('SLM 策略已触发执行'),
      snap ? tr('已生成快照任务：{0}', [snap]) : (response.data?.message || ''),
      6000
    )
    await loadSummaryAndJobs({ silent: true })
  } catch (error) {
    console.error('execute slm policy failed', error)
    pushAlert('error', tr('执行 SLM 策略失败'), apiMessage(error, tr('请检查集群状态与目标仓库。')))
  } finally {
    slmSubmitting.value = false
  }
}

async function toggleSlmService(action) {
  if (slmSubmitting.value || restoreActive.value) return
  const isStop = action === 'stop'
  if (!await confirmDialog.value.ask({
    message: isStop
      ? tr('确认暂停 Elasticsearch SLM 定时快照服务吗？暂停期间不会按计划自动创建快照或执行自动保留清理。')
      : tr('确认启动 Elasticsearch SLM 定时快照服务吗？启动后将按已配置策略恢复定时快照调度。'),
    confirmText: isStop ? tr('确认暂停') : tr('确认启动'),
    danger: isStop
  })) return
  slmSubmitting.value = true
  try {
    const response = await http.post(`/api/admin/backups/elasticsearch/slm/${isStop ? 'stop' : 'start'}`)
    pushAlert('success', response.data?.message || (isStop ? tr('SLM 服务已暂停') : tr('SLM 服务已启动')), '', 6000)
    await loadSummaryAndJobs({ silent: true })
  } catch (error) {
    console.error(`${action} slm failed`, error)
    pushAlert('error', isStop ? tr('暂停 SLM 服务失败') : tr('启动 SLM 服务失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    slmSubmitting.value = false
  }
}

async function executeSlmRetention() {
  if (slmSubmitting.value || restoreActive.value) return
  if (!await confirmDialog.value.ask({
    message: tr('确认立即触发 SLM 保留期清理吗？Elasticsearch 将严格按照各 SLM 策略中已配置的 retention 规则清理已过期的历史快照（策略本身不会被删除）。'),
    confirmText: tr('触发保留清理'),
    danger: true
  })) return
  slmSubmitting.value = true
  try {
    const response = await http.post('/api/admin/backups/elasticsearch/slm/execute-retention')
    pushAlert('success', tr('保留期清理任务已提交'), response.data?.message || '', 7000)
    await loadSummaryAndJobs({ silent: true })
  } catch (error) {
    console.error('execute slm retention failed', error)
    pushAlert('error', tr('触发保留期清理失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    slmSubmitting.value = false
  }
}

async function verifyRepository() {
  if (submitting.value || !selectedRepository.value || restoreActive.value) return
  const repo = selectedRepository.value
  if (!await confirmDialog.value.ask({
    message: tr('确认在 Elasticsearch 集群中校验快照仓库 {0} 的连通性与写权限吗？', [repo]),
    confirmText: tr('确认校验')
  })) return
  submitting.value = true
  try {
    const response = await http.post(`/api/admin/backups/elasticsearch/repositories/${encodeURIComponent(repo)}/verify`)
    const nodeCount = Array.isArray(response.data?.nodes) ? response.data.nodes.length : 0
    pushAlert('success', tr('仓库校验通过'), tr('仓库 {0} 已在 {1} 个节点上校验通过。', [repo, nodeCount]), 6000)
    await loadSummaryAndJobs({ silent: true })
  } catch (error) {
    console.error('verify repository failed', error)
    pushAlert('error', tr('仓库校验失败'), apiMessage(error, tr('请检查 path.repo 或对象存储权限。')))
  } finally {
    submitting.value = false
  }
}

async function enterRestoreMode() {
  if (restoreSubmitting.value) return
  const reason = restoreReason.value.trim()
  if (!reason) {
    pushAlert('warning', tr('请输入进入备份恢复模式的说明'))
    return
  }
  if (!await confirmDialog.value.ask({
    message: tr('进入 Elasticsearch 备份恢复模式后，系统将立即禁止所有与 Elasticsearch 相关的业务检索、上传、写入、分析、导出、导入及新建快照，并解锁「在线恢复」操作，直至手动退出。确认继续吗？'),
    confirmText: tr('进入备份恢复模式'),
    danger: true
  })) return
  restoreSubmitting.value = true
  try {
    await http.post('/api/admin/backups/elasticsearch/restore-mode/enter', { reason })
    restoreReason.value = ''
    pushAlert('warning', tr('已进入 Elasticsearch 备份恢复模式'), tr('所有 ES 业务操作均已禁止，现可执行在线恢复并查看恢复状态明细。'), 7000)
    await refreshAll()
  } catch (error) {
    console.error('enter restore mode failed', error)
    pushAlert('error', tr('进入备份恢复模式失败'), apiMessage(error, tr('请稍后重试。')))
  } finally {
    restoreSubmitting.value = false
  }
}

async function exitRestoreMode() {
  if (restoreSubmitting.value) return
  if (!await confirmDialog.value.ask({
    message: tr('确认退出 Elasticsearch 备份恢复模式吗？退出后系统将重新校验 Elasticsearch 索引并恢复所有 ES 操作。'),
    confirmText: tr('退出备份恢复模式')
  })) return
  restoreSubmitting.value = true
  try {
    const response = await http.post('/api/admin/backups/elasticsearch/restore-mode/exit', {
      revision: restoreMode.value.revision
    })
    const warning = response.data?.warning
    pushAlert(
      warning ? 'warning' : 'success',
      response.data?.message || tr('已退出 Elasticsearch 备份恢复模式'),
      warning || '',
      8000
    )
    await refreshAll()
  } catch (error) {
    console.error('exit restore mode failed', error)
    pushAlert('error', tr('退出备份恢复模式失败'), apiMessage(error, tr('请刷新后重试。')))
  } finally {
    restoreSubmitting.value = false
  }
}

function openGuide() {
  guideDialog.value?.showModal()
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    pushAlert('success', tr('已复制到剪贴板'), '', 2500)
  } catch {
    pushAlert('warning', tr('无法自动复制，请手动选择复制'), '', 3000)
  }
}

onMounted(async () => {
  await refreshAll()
})

useResourceEvents('/api/admin/backups/elasticsearch/restore-mode/events', () => {
  loadSummaryAndJobs({ silent: true })
  loadRestoreHistory(historyOffset.value)
}, { busy: () => loading.value || restoreSubmitting.value })

useResourceEvents('/api/admin/backups/elasticsearch/jobs/events', () => {
  loadSummaryAndJobs({ silent: true })
}, { busy: () => loading.value })

onBeforeUnmount(() => {
  disposed = true
  stopRecoveryTimer()
})
</script>

<template>
  <div class="pointer-events-none fixed right-4 top-20 z-50 flex w-[calc(100vw-2rem)] flex-col items-end gap-2 sm:w-auto">
    <AppAlert v-for="alert in alerts" :key="alert.id" class="pointer-events-auto" v-bind="alert" @close="closeAlert(alert.id)" />
  </div>

  <main class="page-shell">
    <ConfirmDialog ref="confirmDialog" />
    <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="page-title">{{ tr("Elasticsearch 备份") }}</h1>
          <span class="badge badge-outline badge-sm">{{ tr("禁止删除") }}</span>
          <span v-if="restoreActive" class="badge badge-error badge-sm">{{ tr("备份恢复模式中") }}</span>
        </div>
        <p class="mt-1 text-sm text-base-content/60">{{ tr("管理 Elasticsearch 快照仓库、查看快照明细、控制备份恢复模式，并在恢复模式下执行在线恢复与查看恢复状态明细。") }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn btn-ghost btn-sm" @click="openGuide">{{ tr("操作文档") }}</button>
        <button type="button" class="btn btn-outline btn-sm" @click="openRecoveryDialog()">{{ tr("恢复状态明细") }}</button>
        <button class="btn btn-ghost btn-sm" :disabled="loading" @click="refreshAll()">
          <span v-if="loading" class="loading loading-spinner loading-xs"></span>
          {{ tr("刷新") }}
        </button>
        <button
          class="btn btn-outline btn-sm"
          :disabled="restoreActive || !selectedRepository || submitting"
          @click="verifyRepository"
        >
          {{ tr("校验仓库") }}
        </button>
        <button
          class="btn btn-neutral btn-sm"
          :disabled="restoreActive || (summary.repositories || []).length === 0 || submitting"
          @click="openCreateSnapshotDialog"
        >
          {{ tr("立即创建快照") }}
        </button>
      </div>
    </div>

    <EmptyState
      v-if="initialLoadFailed"
      type="error"
      :title="tr(&quot;加载数据失败&quot;)"
      :message="tr(&quot;无法读取 Elasticsearch 备份状态，请检查网络连接和服务器运行状态。&quot;)"
    />

    <template v-else>
      <div v-if="restoreActive" role="alert" class="alert alert-error mb-4">
        <div class="space-y-1">
          <div class="font-semibold">{{ tr("当前处于 Elasticsearch 备份恢复模式") }}</div>
          <div class="text-sm opacity-90">
            {{ tr("所有与 Elasticsearch 相关的业务操作（搜索、资产查询、扫描结果上传、分析统计、数据导入导出、联测及新建快照）均已被禁止；当前可执行受控的「在线恢复」与查看「恢复状态明细」，待退出该模式后恢复正常。") }}
          </div>
          <div class="text-xs opacity-80">
            {{ tr("触发来源：") }}{{ effectiveSourceText }}
            <span v-if="restoreMode.reason"> · {{ tr("说明：") }}{{ restoreMode.reason }}</span>
          </div>
        </div>
      </div>

      <div v-else-if="!summary.available" role="alert" class="alert alert-warning mb-4">
        <span>{{ tr("无法读取 Elasticsearch 快照信息：") }}{{ summary.message || tr("请检查 Elasticsearch 连接状态和快照权限。") }}</span>
      </div>

      <section class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="stat rounded-box border border-base-300 bg-base-100 shadow-sm">
          <div class="stat-title">{{ tr("备份恢复模式") }}</div>
          <div class="stat-value text-xl" :class="restoreActive ? 'text-error' : 'text-success'">
            {{ restoreActive ? tr("已开启") : tr("正常运行") }}
          </div>
          <div class="stat-desc truncate">{{ effectiveSourceText }}</div>
        </div>
        <div class="stat rounded-box border border-base-300 bg-base-100 shadow-sm">
          <div class="stat-title">{{ tr("快照仓库 / 定时策略") }}</div>
          <div class="stat-value text-2xl">{{ (summary.repositories || []).length }} / {{ slmPolicies.length }}</div>
          <div class="stat-desc truncate">
            ES {{ summary.elasticsearch?.serverVersion || summary.elasticsearch?.expectedVersion || '--' }}
            <template v-if="summary.slmAvailable && slmOperationMode">
              · SLM {{ slmOperationModeInfo(slmOperationMode).label }}
            </template>
          </div>
        </div>
        <div class="stat rounded-box border border-base-300 bg-base-100 shadow-sm">
          <div class="stat-title">{{ tr("当前仓库快照") }}</div>
          <div class="stat-value text-2xl">{{ snapshots.length }}</div>
          <div class="stat-desc">
            {{ latestSuccessSnapshot ? tr("最近成功：{0}", [formatMillis(latestSuccessSnapshot.endTimeInMillis || latestSuccessSnapshot.startTimeInMillis)]) : tr("暂无成功快照") }}
          </div>
        </div>
        <div class="stat rounded-box border border-base-300 bg-base-100 shadow-sm">
          <div class="stat-title">{{ tr("进行中快照 / 失败记录") }}</div>
          <div class="stat-value text-xl">{{ (summary.runningSnapshots || []).length }} / {{ failedJobsCount }}</div>
          <div class="stat-desc">{{ tr("最近 20 条手动操作记录") }}</div>
        </div>
      </section>

      <!-- Section Tabs -->
      <div role="tablist" class="tabs tabs-border mt-5 overflow-x-auto flex-nowrap" :aria-label="tr(&quot;Elasticsearch 备份功能视图&quot;)">
        <button
          type="button"
          role="tab"
          class="tab gap-2 whitespace-nowrap"
          :class="{ 'tab-active': activeTab === 'snapshots' }"
          :aria-selected="activeTab === 'snapshots'"
          @click="activeTab = 'snapshots'"
        >
          <span>{{ tr("快照与仓库") }}</span>
          <span class="badge badge-ghost badge-xs">{{ snapshots.length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="tab gap-2 whitespace-nowrap"
          :class="{ 'tab-active': activeTab === 'slm' }"
          :aria-selected="activeTab === 'slm'"
          @click="activeTab = 'slm'"
        >
          <span>{{ tr("定时策略 (SLM)") }}</span>
          <span class="badge badge-xs" :class="slmOperationMode === 'STOPPED' ? 'badge-warning' : 'badge-ghost'">{{ slmPolicies.length }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="tab gap-2 whitespace-nowrap"
          :class="{ 'tab-active': activeTab === 'restore-mode' }"
          :aria-selected="activeTab === 'restore-mode'"
          @click="activeTab = 'restore-mode'"
        >
          <span>{{ tr("恢复模式") }}</span>
          <span v-if="restoreActive" class="badge badge-error badge-xs">{{ tr("已开启") }}</span>
        </button>
        <button
          type="button"
          role="tab"
          class="tab gap-2 whitespace-nowrap"
          :class="{ 'tab-active': activeTab === 'jobs' }"
          :aria-selected="activeTab === 'jobs'"
          @click="activeTab = 'jobs'"
        >
          <span>{{ tr("操作记录") }}</span>
          <span class="badge badge-xs" :class="failedJobsCount > 0 ? 'badge-error' : 'badge-ghost'">{{ jobs.length }}</span>
        </button>
      </div>

      <!-- Tab: Restore Mode Control + History -->
      <template v-if="activeTab === 'restore-mode'">
      <!-- Restore Mode Control Card -->
      <section class="mt-4 card border border-base-300 bg-base-100 shadow-sm">
        <div class="card-body gap-4 p-4 sm:p-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="font-semibold">{{ tr("Elasticsearch 备份恢复模式") }}</h2>
                <span class="badge badge-sm" :class="restoreActive ? 'badge-error' : 'badge-success'">
                  {{ restoreActive ? tr("已开启") : tr("未开启") }}
                </span>
                <span v-if="restoreMode.startupLocked" class="badge badge-warning badge-sm">
                  {{ tr("启动参数 / 配置 / 环境变量锁定") }}
                </span>
              </div>
              <p class="mt-1 text-xs text-base-content/60">
                {{ tr("支持通过 Web 管理、CLI 管理命令、CLI 启动参数、config.toml 配置文件或 Docker 环境变量进入；进入后禁止全部 ES 业务操作，并允许执行在线恢复。") }}
              </p>
            </div>
            <button type="button" class="btn btn-link btn-sm btn-neutral h-auto min-h-0 px-0" @click="openGuide">
              {{ tr("查看五种进入方式与恢复步骤") }}
            </button>
          </div>

          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("启动锁定来源") }}</div>
              <div class="mt-1 text-sm font-medium">{{ restoreMode.startupSource ? restoreModeSourceLabel(restoreMode.startupSource === 'cli' ? 'cli_arg' : restoreMode.startupSource) : tr("无") }}</div>
            </div>
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("运行时开关（Web / CLI）") }}</div>
              <div class="mt-1 text-sm font-medium">{{ restoreMode.runtimeEnabled ? tr("已开启") : tr("已关闭") }}</div>
            </div>
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("开始时间 / 操作者") }}</div>
              <div class="mt-1 text-sm font-medium">{{ formatTime(restoreMode.startedAt) }} <span v-if="restoreMode.startedByName" class="text-xs text-base-content/65">({{ restoreMode.startedByName }})</span></div>
            </div>
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("状态版本") }}</div>
              <div class="mt-1 text-sm font-medium">{{ restoreMode.revision ?? 0 }}</div>
            </div>
          </div>

          <div v-if="restoreMode.startupLocked" role="alert" class="alert alert-warning text-sm">
            <span>
              {{ tr("当前通过启动配置锁定处于备份恢复模式（{0}）。如需彻底退出，请移除 --elasticsearch-restore-mode 参数、将 config.toml 中 elasticsearch.restore_mode 设为 false 或将 Docker 环境变量 NM__ELASTICSEARCH__RESTORE_MODE 设为 false 后重启服务。", [restoreModeSourceLabel(restoreMode.startupSource === 'cli' ? 'cli_arg' : restoreMode.startupSource)]) }}
            </span>
          </div>

          <div v-if="!restoreMode.runtimeEnabled" class="flex flex-col gap-3 sm:flex-row sm:items-end">
            <fieldset class="fieldset min-w-0 flex-1">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-restore-reason`">{{ tr("进入原因 / 维护说明") }}</label></legend>
              <input
                :id="`${formFieldId}-restore-reason`"
                v-model="restoreReason"
                type="text"
                maxlength="500"
                class="input input-bordered w-full"
                :placeholder="tr(&quot;例如：准备从快照 snap-20261224 恢复业务索引&quot;)"
              />
            </fieldset>
            <button
              class="btn btn-error sm:mb-1"
              :disabled="restoreSubmitting || !restoreReason.trim()"
              @click="enterRestoreMode"
            >
              <span v-if="restoreSubmitting" class="loading loading-spinner loading-xs"></span>
              {{ tr("进入备份恢复模式") }}
            </button>
          </div>
          <div v-else class="flex flex-wrap items-center justify-between gap-3 rounded-box border border-error/30 bg-error/5 p-3">
            <div class="text-sm">
              <div class="font-medium">{{ tr("当前运行时说明：") }}{{ restoreMode.reason || '--' }}</div>
              <div class="text-xs text-base-content/65">{{ tr("确认 Elasticsearch 恢复完成且恢复状态明细中所有分片达到 DONE 后，点击右侧按钮退出备份恢复模式。") }}</div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="btn btn-ghost btn-sm" @click="openRecoveryDialog({ autoRefresh: true })">
                {{ tr("查看恢复状态明细") }}
              </button>
              <button
                class="btn btn-outline btn-error btn-sm"
                :disabled="restoreSubmitting"
                @click="exitRestoreMode"
              >
                <span v-if="restoreSubmitting" class="loading loading-spinner loading-xs"></span>
                {{ restoreMode.startupLocked ? tr("关闭运行时开关") : tr("退出备份恢复模式") }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- Restore Mode History (PG-backed) -->
      <section class="mt-4 overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-sm">
        <div class="flex items-center justify-between border-b border-base-300 px-4 py-3">
          <div>
            <h2 class="font-semibold">{{ tr("备份恢复模式历史") }}</h2>
            <p class="text-xs text-base-content/55">{{ tr("记录每次通过 Web 管理或 CLI 管理进入/退出备份恢复模式的审计轨迹。") }}</p>
          </div>
          <span class="text-xs text-base-content/60">{{ tr("共") }} {{ historyTotal }} {{ tr("条") }}</span>
        </div>
        <div v-if="historyLoading" class="flex justify-center py-10"><span class="loading loading-spinner loading-md"></span></div>
        <EmptyState v-else-if="historyItems.length === 0" :title="tr(&quot;暂无切换历史&quot;)" :message="tr(&quot;尚未记录通过 Web 或 CLI 进入备份恢复模式的操作。&quot;)" />
        <div v-else class="overflow-x-auto">
          <table class="table table-zebra table-sm">
            <thead>
              <tr>
                <th>{{ tr("开始时间") }}</th>
                <th>{{ tr("结束时间") }}</th>
                <th>{{ tr("持续时长") }}</th>
                <th>{{ tr("进入来源") }}</th>
                <th>{{ tr("操作者") }}</th>
                <th>{{ tr("说明") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in historyItems" :key="item.sessionId">
                <td class="whitespace-nowrap text-xs">{{ formatTime(item.startedAt) }}</td>
                <td class="whitespace-nowrap text-xs">{{ item.inProgress ? tr("进行中") : formatTime(item.endedAt) }}</td>
                <td class="whitespace-nowrap text-xs">{{ formatDurationSeconds(item.actualDurationSeconds) }}</td>
                <td class="text-xs">{{ restoreModeSourceLabel(item.source) }}</td>
                <td class="text-xs">{{ item.startedByUsername }}<span v-if="item.endedByUsername"> → {{ item.endedByUsername }}</span></td>
                <td class="max-w-md whitespace-pre-wrap break-words text-xs">{{ item.reason || '--' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="historyTotal > HISTORY_PAGE_SIZE" class="flex items-center justify-end gap-3 border-t border-base-300 px-4 py-3">
          <span class="text-xs text-base-content/60">{{ tr("第") }} {{ historyPage }} / {{ historyPages }} {{ tr("页") }}</span>
          <button class="btn btn-xs" :disabled="historyLoading || historyOffset === 0" @click="loadRestoreHistory(Math.max(0, historyOffset - HISTORY_PAGE_SIZE))">{{ tr("上一页") }}</button>
          <button class="btn btn-xs" :disabled="historyLoading || historyOffset + HISTORY_PAGE_SIZE >= historyTotal" @click="loadRestoreHistory(historyOffset + HISTORY_PAGE_SIZE)">{{ tr("下一页") }}</button>
        </div>
      </section>
      </template>

      <!-- Tab: Repositories & Snapshots Section -->
      <section v-if="activeTab === 'snapshots'" class="mt-4 overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-sm">
        <div class="flex flex-col gap-3 border-b border-base-300 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-semibold">{{ tr("快照仓库与备份明细") }}</h2>
              <span v-if="restoreActive" class="badge badge-warning badge-xs">{{ tr("在线恢复已解锁") }}</span>
            </div>
            <p class="mt-0.5 text-xs text-base-content/55">
              {{ tr("禁止删除任何快照或仓库；在线恢复仅支持「关闭索引后恢复」或「重命名恢复」，且必须先进入 ES 恢复模式。") }}
            </p>
          </div>
          <div v-if="(summary.repositories || []).length > 0" class="flex flex-wrap items-center gap-2 lg:flex-nowrap lg:justify-end">
            <select
              v-model="selectedRepository"
              class="select select-bordered select-sm !w-auto min-w-40 max-w-56 shrink-0"
              :aria-label="tr(&quot;选择快照仓库&quot;)"
              @change="selectRepository(selectedRepository)"
            >
              <option v-for="repo in summary.repositories" :key="repo.name" :value="repo.name">
                {{ repo.name }} ({{ repo.repoType }})
              </option>
            </select>
            <select
              v-model="snapshotStateFilter"
              class="select select-bordered select-sm !w-auto min-w-28 shrink-0"
              :aria-label="tr(&quot;按状态筛选&quot;)"
            >
              <option value="all">{{ tr("全部状态") }}</option>
              <option value="SUCCESS">{{ tr("成功") }}</option>
              <option value="IN_PROGRESS">{{ tr("进行中") }}</option>
              <option value="PARTIAL">{{ tr("部分成功") }}</option>
              <option value="FAILED">{{ tr("失败") }}</option>
            </select>
            <input
              v-model="snapshotFilter"
              type="search"
              class="input input-bordered input-sm w-full sm:w-52 shrink-0"
              :placeholder="tr(&quot;搜索快照名称或备注&quot;)"
            />
          </div>
        </div>

        <div v-if="loading && !(summary.repositories || []).length" class="p-5">
          <div class="skeleton h-48 w-full"></div>
        </div>
        <div v-else-if="(summary.repositories || []).length === 0" class="p-6">
          <EmptyState
            :title="tr(&quot;未检测到快照仓库&quot;)"
            :message="tr(&quot;请先在 Elasticsearch 集群中注册快照仓库（如 fs / s3），点击右上角「操作文档」查看详细配置命令。&quot;)"
          />
        </div>
        <template v-else>
          <!-- Active repository metadata -->
          <div v-if="activeRepositoryObj" class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200/40 px-4 py-2.5 text-xs">
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span><strong>{{ tr("当前仓库：") }}</strong><code class="font-mono">{{ activeRepositoryObj.name }}</code></span>
              <span><strong>{{ tr("类型：") }}</strong>{{ activeRepositoryObj.repoType }}</span>
              <span v-if="activeRepositoryObj.settings?.location"><strong>{{ tr("路径：") }}</strong><code class="font-mono">{{ activeRepositoryObj.settings.location }}</code></span>
              <span v-if="activeRepositoryObj.settings?.bucket"><strong>Bucket：</strong><code class="font-mono">{{ activeRepositoryObj.settings.bucket }}</code></span>
              <span v-if="activeRepositoryObj.settings?.compress !== undefined"><strong>{{ tr("压缩：") }}</strong>{{ String(activeRepositoryObj.settings.compress) }}</span>
            </div>
            <span v-if="!restoreActive" class="text-base-content/60">
              {{ tr("提示：进入「ES 备份恢复模式」后可在下方直接发起在线恢复。") }}
            </span>
          </div>

          <!-- Running snapshots bar -->
          <div v-if="(summary.runningSnapshots || []).length > 0" class="border-b border-base-300 bg-info/10 px-4 py-3">
            <div class="text-xs font-semibold text-info">{{ tr("正在执行的快照") }}</div>
            <div class="mt-2 grid gap-2 md:grid-cols-2">
              <div v-for="run in summary.runningSnapshots" :key="`${run.repository}-${run.snapshot}`" class="rounded-box bg-base-100 p-2.5 text-xs shadow-xs">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-mono font-medium">{{ run.repository }} / {{ run.snapshot }}</span>
                  <span class="badge badge-info badge-xs">{{ run.state }}</span>
                </div>
                <div class="mt-1 text-base-content/65">
                  {{ tr("分片：{0} / {1}", [run.shardsDone, run.shardsTotal]) }} · {{ formatBytes(run.processedSizeInBytes) }} / {{ formatBytes(run.totalSizeInBytes) }}
                </div>
              </div>
            </div>
          </div>

          <div v-if="snapshotsLoading" class="p-5"><div class="skeleton h-40 w-full"></div></div>
          <EmptyState
            v-else-if="filteredSnapshots.length === 0"
            :title="tr(&quot;暂无符合条件的快照&quot;)"
            :message="tr(&quot;点击「立即创建快照」或在 Elasticsearch 中配置 SLM 定时快照策略。&quot;)"
          />
          <div v-else class="overflow-x-auto">
            <table class="table table-zebra">
              <thead>
                <tr>
                  <th>{{ tr("快照名称") }}</th>
                  <th>{{ tr("状态") }}</th>
                  <th>{{ tr("开始时间") }}</th>
                  <th>{{ tr("耗时") }}</th>
                  <th>{{ tr("索引 / 数据流") }}</th>
                  <th>{{ tr("分片 (成功/总计/失败)") }}</th>
                  <th>{{ tr("版本") }}</th>
                  <th>{{ tr("备注") }}</th>
                  <th class="text-right">{{ tr("操作") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in filteredSnapshots" :key="`${item.repository}-${item.snapshot}`">
                  <td class="font-mono text-xs">{{ item.snapshot }}</td>
                  <td><span class="badge badge-sm" :class="snapshotStateInfo(item.state).class">{{ snapshotStateInfo(item.state).label }}</span></td>
                  <td class="whitespace-nowrap text-xs">{{ formatMillis(item.startTimeInMillis) }}</td>
                  <td class="whitespace-nowrap text-xs">{{ formatDurationMs(item.durationInMillis) }}</td>
                  <td class="text-xs">{{ item.indicesCount }} / {{ item.dataStreamsCount }}</td>
                  <td class="text-xs">
                    <span>{{ item.shards?.successful ?? 0 }} / {{ item.shards?.total ?? 0 }}</span>
                    <span v-if="(item.shards?.failed ?? 0) > 0" class="ml-1 font-semibold text-error">({{ item.shards.failed }})</span>
                  </td>
                  <td class="font-mono text-xs">{{ item.version || '--' }}</td>
                  <td class="max-w-xs truncate text-xs text-base-content/70">{{ item.metadata?.remark || '--' }}</td>
                  <td class="whitespace-nowrap text-right">
                    <div class="inline-flex items-center gap-1">
                      <button class="btn btn-ghost btn-xs" @click="openSnapshotDetail(item)">{{ tr("查看明细") }}</button>
                      <button
                        class="btn btn-outline btn-warning btn-xs"
                        :disabled="!restoreActive || !isRestorableSnapshot(item)"
                        :title="!restoreActive ? tr(&quot;需先进入 ES 备份恢复模式&quot;) : (!isRestorableSnapshot(item) ? tr(&quot;仅支持恢复成功或部分成功的快照&quot;) : tr(&quot;在线恢复此快照&quot;))"
                        @click="openOnlineRestoreDialog(item)"
                      >
                        {{ tr("在线恢复") }}
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>

      <!-- Tab: SLM Policies Management (create/edit/execute/start/stop/retention; deletion strictly prohibited) -->
      <section v-if="activeTab === 'slm'" class="mt-4 overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-sm">
        <div class="flex flex-col gap-3 border-b border-base-300 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-semibold">{{ tr("Elasticsearch 定时快照策略 (SLM)") }}</h2>
              <span class="badge badge-outline badge-xs">{{ tr("禁止删除策略") }}</span>
              <span v-if="summary.slmAvailable && slmOperationMode" class="badge badge-xs" :class="slmOperationModeInfo(slmOperationMode).class">
                {{ tr("调度服务：") }}{{ slmOperationModeInfo(slmOperationMode).label }}
              </span>
            </div>
            <p class="mt-0.5 text-xs text-base-content/55">
              {{ tr("支持新建、编辑、立即执行 SLM 策略、启停 SLM 服务以及按策略触发保留期清理；不支持删除 SLM 策略。") }}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-if="summary.slmAvailable && slmOperationMode === 'STOPPED'"
              type="button"
              class="btn btn-outline btn-success btn-sm"
              :disabled="restoreActive || slmSubmitting"
              @click="toggleSlmService('start')"
            >
              {{ tr("启动 SLM 服务") }}
            </button>
            <button
              v-else-if="summary.slmAvailable"
              type="button"
              class="btn btn-outline btn-warning btn-sm"
              :disabled="restoreActive || slmSubmitting"
              @click="toggleSlmService('stop')"
            >
              {{ tr("暂停 SLM 服务") }}
            </button>
            <button
              v-if="summary.slmAvailable"
              type="button"
              class="btn btn-outline btn-sm"
              :disabled="restoreActive || slmSubmitting"
              @click="executeSlmRetention"
            >
              {{ tr("触发保留清理") }}
            </button>
            <button
              type="button"
              class="btn btn-neutral btn-sm"
              :disabled="restoreActive || !summary.available || (summary.repositories || []).length === 0 || slmSubmitting"
              @click="openCreateSlmPolicyDialog"
            >
              {{ tr("新建 SLM 策略") }}
            </button>
          </div>
        </div>

        <!-- Global SLM stats strip -->
        <div v-if="summary.slmStats" class="grid gap-3 border-b border-base-300 bg-base-200/40 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="rounded-box bg-base-100 px-3 py-2 shadow-xs">
            <div class="text-xs text-base-content/60">{{ tr("累计快照成功 / 失败") }}</div>
            <div class="mt-0.5 text-sm font-semibold">
              <span class="text-success">{{ summary.slmStats.totalSnapshotsTaken }}</span>
              /
              <span :class="summary.slmStats.totalSnapshotsFailed > 0 ? 'text-error' : ''">{{ summary.slmStats.totalSnapshotsFailed }}</span>
            </div>
          </div>
          <div class="rounded-box bg-base-100 px-3 py-2 shadow-xs">
            <div class="text-xs text-base-content/60">{{ tr("保留清理执行次数") }}</div>
            <div class="mt-0.5 text-sm font-semibold">{{ summary.slmStats.retentionRuns }}</div>
          </div>
          <div class="rounded-box bg-base-100 px-3 py-2 shadow-xs">
            <div class="text-xs text-base-content/60">{{ tr("已清理过期快照 / 删除失败") }}</div>
            <div class="mt-0.5 text-sm font-semibold">
              {{ summary.slmStats.totalSnapshotsDeleted }} / {{ summary.slmStats.totalSnapshotDeletionFailures }}
            </div>
          </div>
          <div class="rounded-box bg-base-100 px-3 py-2 shadow-xs">
            <div class="text-xs text-base-content/60">{{ tr("保留清理失败 / 超时") }}</div>
            <div class="mt-0.5 text-sm font-semibold">
              <span :class="summary.slmStats.retentionFailed > 0 ? 'text-error' : ''">{{ summary.slmStats.retentionFailed }}</span>
              /
              <span :class="summary.slmStats.retentionTimedOut > 0 ? 'text-warning' : ''">{{ summary.slmStats.retentionTimedOut }}</span>
            </div>
          </div>
        </div>

        <div v-if="!summary.slmAvailable" class="p-6">
          <EmptyState
            :title="tr(&quot;当前无法访问 Elasticsearch SLM 接口&quot;)"
            :message="tr(&quot;请检查 Elasticsearch 集群连接状态以及当前账号是否具备 manage_slm / read_slm 集群权限。&quot;)"
          />
        </div>
        <div v-else-if="slmPolicies.length === 0" class="p-6">
          <EmptyState
            :title="tr(&quot;暂无 SLM 定时快照策略&quot;)"
            :message="tr(&quot;点击右上角「新建 SLM 策略」配置定时快照与自动保留规则。&quot;)"
          />
        </div>
        <div v-else class="overflow-x-auto">
          <table class="table table-zebra table-sm">
            <thead>
              <tr>
                <th>{{ tr("策略名称") }}</th>
                <th>{{ tr("目标仓库") }}</th>
                <th>{{ tr("快照模板") }}</th>
                <th>{{ tr("调度计划 (Cron)") }}</th>
                <th>{{ tr("保留规则") }}</th>
                <th>{{ tr("下次执行") }}</th>
                <th>{{ tr("最近状态 / 累计") }}</th>
                <th class="text-right">{{ tr("操作") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="policy in slmPolicies" :key="policy.name">
                <td>
                  <div class="flex items-center gap-1.5">
                    <span class="font-mono text-xs font-medium">{{ policy.name }}</span>
                    <span v-if="policy.version" class="badge badge-ghost badge-xs">v{{ policy.version }}</span>
                  </div>
                  <div v-if="policy.config?.metadata?.remark" class="mt-0.5 max-w-xs truncate text-xs text-base-content/55">
                    {{ policy.config.metadata.remark }}
                  </div>
                </td>
                <td class="font-mono text-xs">{{ policy.repository || '--' }}</td>
                <td class="max-w-44 truncate font-mono text-xs">{{ policy.snapshotName || '--' }}</td>
                <td class="whitespace-nowrap font-mono text-xs">{{ policy.schedule || '--' }}</td>
                <td class="max-w-48 text-xs text-base-content/75">{{ formatSlmRetention(policy.retention) }}</td>
                <td class="whitespace-nowrap text-xs">
                  {{ policy.nextExecutionMillis ? formatMillis(policy.nextExecutionMillis) : formatTime(policy.nextExecution) }}
                </td>
                <td class="whitespace-nowrap text-xs">
                  <div class="flex flex-wrap items-center gap-1">
                    <span v-if="policy.inProgress" class="badge badge-info badge-xs">{{ tr("执行中") }}</span>
                    <span v-else-if="policy.lastFailure && (!policy.lastSuccess || (policy.lastFailure.time || 0) > (policy.lastSuccess.time || 0))" class="badge badge-error badge-xs">{{ tr("上次失败") }}</span>
                    <span v-else-if="policy.lastSuccess" class="badge badge-success badge-xs">{{ tr("上次成功") }}</span>
                    <span v-else class="badge badge-ghost badge-xs">{{ tr("未执行") }}</span>
                    <span v-if="policy.stats" class="text-base-content/65">
                      {{ policy.stats.snapshotsTaken }}/{{ policy.stats.snapshotsFailed }}
                    </span>
                  </div>
                </td>
                <td class="whitespace-nowrap text-right">
                  <div class="inline-flex items-center gap-1">
                    <button type="button" class="btn btn-ghost btn-xs" @click="openSlmDetail(policy)">{{ tr("详情") }}</button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-xs"
                      :disabled="restoreActive || slmSubmitting"
                      @click="openEditSlmPolicyDialog(policy)"
                    >
                      {{ tr("编辑") }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline btn-xs"
                      :disabled="restoreActive || slmSubmitting"
                      @click="executeSlmPolicy(policy)"
                    >
                      {{ tr("立即执行") }}
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Tab: Manual ES Backup Job History (PG-backed) -->
      <section v-if="activeTab === 'jobs'" class="mt-4 overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 px-4 py-3">
          <div>
            <h2 class="font-semibold">{{ tr("手动操作记录") }}</h2>
            <p class="text-xs text-base-content/55">{{ tr("记录页面提交的快照创建、仓库校验、在线恢复与 SLM 策略操作（持久化于 PostgreSQL，不允许删除）。") }}</p>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" @click="openRecoveryDialog()">{{ tr("查看全部恢复状态") }}</button>
        </div>
        <EmptyState v-if="jobs.length === 0" :title="tr(&quot;暂无手动操作记录&quot;)" :message="tr(&quot;可以在上方校验仓库、创建手动快照、管理 SLM 策略或在恢复模式下执行在线恢复。&quot;)" />
        <div v-else class="overflow-x-auto">
          <table class="table table-zebra">
            <thead>
              <tr>
                <th>{{ tr("创建时间") }}</th>
                <th>{{ tr("操作") }}</th>
                <th>{{ tr("仓库 / 目标") }}</th>
                <th>{{ tr("快照 / 策略名称") }}</th>
                <th>{{ tr("模式 / 范围") }}</th>
                <th>{{ tr("状态") }}</th>
                <th>{{ tr("发起人") }}</th>
                <th>{{ tr("备注 / 错误") }}</th>
                <th class="text-right"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="job in jobs" :key="job.id">
                <td class="whitespace-nowrap text-xs">{{ formatTime(job.createdAt) }}</td>
                <td><span class="badge badge-sm" :class="esJobOperationInfo(job.operation).class">{{ esJobOperationInfo(job.operation).label }}</span></td>
                <td class="font-mono text-xs">{{ job.repository }}</td>
                <td class="font-mono text-xs">{{ job.snapshotName || '--' }}</td>
                <td class="text-xs">
                  <template v-if="job.operation === 'restore'">
                    {{ restoreModeStrategyLabel(job.detail?.mode) }}
                    <span v-if="Array.isArray(job.detail?.restoredIndices)" class="text-base-content/60">
                      ({{ job.detail.restoredIndices.length }})
                    </span>
                  </template>
                  <template v-else-if="job.scope === 'slm'">
                    {{ tr("SLM 调度") }}
                  </template>
                  <template v-else-if="job.scope === 'selected'">
                    {{ tr("手动勾选索引") }}
                  </template>
                  <template v-else>
                    {{ job.scope === 'all' ? tr("全部索引") : tr("系统业务索引") }}
                  </template>
                </td>
                <td><span class="badge badge-sm" :class="esJobStatusInfo(job.status).class">{{ esJobStatusInfo(job.status).label }}</span></td>
                <td class="text-xs">{{ job.requestedByName || '--' }}</td>
                <td class="max-w-sm truncate text-xs" :class="job.errorMessage ? 'text-error' : 'text-base-content/70'">
                  {{ job.errorMessage || job.remark || '--' }}
                </td>
                <td class="whitespace-nowrap text-right">
                  <button
                    v-if="job.operation === 'restore' && job.status === 'submitted'"
                    class="btn btn-ghost btn-xs"
                    @click="openRecoveryDialog({ indices: job.detail?.restoredIndices || [], autoRefresh: true })"
                  >
                    {{ tr("恢复状态") }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </main>

  <!-- Create Snapshot Modal -->
  <dialog ref="createSnapshotDialog" class="modal">
    <div class="modal-box max-h-[90vh] max-w-2xl overflow-y-auto">
      <h3 class="text-lg font-semibold">{{ tr("创建 Elasticsearch 快照") }}</h3>
      <p class="mt-1 text-sm text-base-content/60">{{ tr("快照将异步提交至 Elasticsearch 集群执行；系统不允许通过页面删除已创建的快照。") }}</p>
      <div class="mt-4 space-y-4">
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-snap-repo`">{{ tr("目标仓库") }}</label></legend>
          <select :id="`${formFieldId}-snap-repo`" v-model="snapshotForm.repository" class="select select-bordered w-full font-mono">
            <option v-for="repo in summary.repositories || []" :key="repo.name" :value="repo.name">
              {{ repo.name }} ({{ repo.repoType }})
            </option>
          </select>
        </fieldset>
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-snap-name`">{{ tr("快照名称（可选）") }}</label></legend>
          <input
            :id="`${formFieldId}-snap-name`"
            v-model="snapshotForm.snapshotName"
            type="text"
            maxlength="128"
            class="input input-bordered w-full font-mono"
            :placeholder="tr(&quot;留空自动生成，如 nm-manual-20261224-180000&quot;)"
          />
          <div class="label text-xs text-base-content/60">{{ tr("仅允许小写字母、数字、下划线、连字符和点；快照名称在仓库内需唯一。") }}</div>
        </fieldset>
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-snap-scope`">{{ tr("备份范围") }}</label></legend>
          <select :id="`${formFieldId}-snap-scope`" v-model="snapshotForm.scope" class="select select-bordered w-full">
            <option value="managed">{{ tr("仅系统业务索引（推荐）") }}</option>
            <option value="all">{{ tr("集群全部索引") }}</option>
            <option value="selected">{{ tr("手动勾选集群索引 / 数据流") }}</option>
          </select>
        </fieldset>

        <!-- Manual index selection panel -->
        <div v-if="snapshotForm.scope === 'selected'" class="rounded-box border border-base-300 p-3">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <input
              v-model="snapshotIndexSearch"
              type="search"
              class="input input-bordered input-xs w-52"
              :placeholder="tr(&quot;筛选索引或数据流名称&quot;)"
            />
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
              <span class="text-base-content/65">{{ tr("已选 {0} 个", [snapshotForm.selectedIndices.length]) }}</span>
              <button type="button" class="btn btn-ghost btn-xs" @click="selectManagedSnapshotIndices">{{ tr("仅选系统索引") }}</button>
              <button type="button" class="btn btn-ghost btn-xs" @click="selectAllFilteredSnapshotIndices">{{ tr("全选当前") }}</button>
              <button type="button" class="btn btn-ghost btn-xs" @click="clearSelectedSnapshotIndices">{{ tr("清空") }}</button>
              <button type="button" class="btn btn-ghost btn-xs" :disabled="clusterIndicesLoading" @click="loadClusterIndices({ force: true })">{{ tr("刷新") }}</button>
            </div>
          </div>
          <div v-if="clusterIndicesLoading" class="py-3"><div class="skeleton h-28 w-full"></div></div>
          <div v-else-if="filteredSnapshotClusterIndices.length === 0" class="py-4 text-center text-xs text-base-content/60">
            {{ tr("未找到匹配的索引或数据流") }}
          </div>
          <div v-else class="max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">
            <label
              v-for="item in filteredSnapshotClusterIndices"
              :key="item.name"
              class="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 hover:bg-base-200/70"
            >
              <span class="flex min-w-0 items-center gap-2">
                <input
                  type="checkbox"
                  class="checkbox checkbox-xs"
                  :checked="snapshotForm.selectedIndices.includes(item.name)"
                  @change="toggleSnapshotIndex(item.name)"
                />
                <span class="truncate font-mono">{{ item.name }}</span>
              </span>
              <span class="flex shrink-0 items-center gap-1">
                <span v-if="item.managed" class="badge badge-neutral badge-xs">{{ tr("系统索引") }}</span>
                <span v-if="item.isDataStream" class="badge badge-info badge-xs">{{ tr("数据流") }}</span>
                <span v-if="item.storeSize" class="text-base-content/55">{{ item.storeSize }}</span>
              </span>
            </label>
          </div>
        </div>

        <label class="flex cursor-pointer items-center gap-2 text-sm">
          <input v-model="snapshotForm.includeGlobalState" type="checkbox" class="checkbox checkbox-sm" />
          <span>{{ tr("包含集群全局状态 (include_global_state)") }}</span>
        </label>
        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-snap-remark`">{{ tr("操作备注") }}</label></legend>
          <textarea
            :id="`${formFieldId}-snap-remark`"
            v-model="snapshotForm.remark"
            maxlength="500"
            class="textarea textarea-bordered min-h-20 w-full"
            :placeholder="tr(&quot;例如：版本升级前手动快照&quot;)"
          ></textarea>
        </fieldset>
      </div>
      <div class="modal-action">
        <form method="dialog"><button class="btn btn-ghost" :disabled="submitting">{{ tr("取消") }}</button></form>
        <button class="btn btn-neutral" :disabled="submitting" @click="submitCreateSnapshot">
          <span v-if="submitting" class="loading loading-spinner loading-sm"></span>
          {{ tr("确认创建") }}
        </button>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>

  <!-- Create / Edit SLM Policy Modal -->
  <dialog ref="slmPolicyDialog" class="modal">
    <div class="modal-box max-h-[90vh] max-w-3xl overflow-y-auto">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 class="text-lg font-semibold">
            {{ slmFormMode === 'edit' ? tr("编辑 SLM 定时快照策略") : tr("新建 SLM 定时快照策略") }}
          </h3>
          <p class="mt-0.5 text-xs text-base-content/60">
            {{ tr("SLM 策略由 Elasticsearch 集群定时调度执行；创建后支持随时编辑、启停与手动触发，不允许通过页面删除。") }}
          </p>
        </div>
        <form method="dialog"><button class="btn btn-ghost btn-sm" :disabled="slmSubmitting">{{ tr("关闭") }}</button></form>
      </div>

      <div class="mt-4 space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-slm-id`">{{ tr("策略名称 (Policy ID)") }}</label></legend>
            <input
              :id="`${formFieldId}-slm-id`"
              v-model="slmForm.policyId"
              type="text"
              maxlength="128"
              class="input input-bordered input-sm w-full font-mono"
              :readonly="slmFormMode === 'edit'"
              :disabled="slmFormMode === 'edit'"
              placeholder="nm-daily-snapshots"
            />
          </fieldset>
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-slm-repo`">{{ tr("目标仓库") }}</label></legend>
            <select :id="`${formFieldId}-slm-repo`" v-model="slmForm.repository" class="select select-bordered select-sm w-full font-mono">
              <option v-for="repo in summary.repositories || []" :key="repo.name" :value="repo.name">
                {{ repo.name }} ({{ repo.repoType }})
              </option>
            </select>
          </fieldset>
        </div>

        <div class="grid gap-3 sm:grid-cols-2">
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-slm-snap`">{{ tr("快照名称模板") }}</label></legend>
            <input
              :id="`${formFieldId}-slm-snap`"
              v-model="slmForm.snapshotName"
              type="text"
              maxlength="200"
              class="input input-bordered input-sm w-full font-mono"
              placeholder="<nm-daily-{now/d}>"
            />
            <div class="mt-1 flex flex-wrap gap-1">
              <button type="button" class="btn btn-ghost btn-xs font-mono" @click="slmForm.snapshotName = '<nm-daily-{now/d}>'">&lt;nm-daily-{now/d}&gt;</button>
              <button type="button" class="btn btn-ghost btn-xs font-mono" @click="slmForm.snapshotName = '<nm-hourly-{now/h}>'">&lt;nm-hourly-{now/h}&gt;</button>
            </div>
          </fieldset>
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-slm-schedule`">{{ tr("调度计划 (Quartz Cron)") }}</label></legend>
            <input
              :id="`${formFieldId}-slm-schedule`"
              v-model="slmForm.schedule"
              type="text"
              maxlength="128"
              class="input input-bordered input-sm w-full font-mono"
              placeholder="0 30 2 * * ?"
            />
            <div class="mt-1 flex flex-wrap gap-1">
              <button
                v-for="preset in slmSchedulePresetList"
                :key="preset.cron"
                type="button"
                class="btn btn-ghost btn-xs"
                @click="slmForm.schedule = preset.cron"
              >
                {{ preset.label }}
              </button>
            </div>
          </fieldset>
        </div>

        <!-- Scope -->
        <div class="space-y-2">
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${formFieldId}-slm-scope`">{{ tr("备份索引范围") }}</label></legend>
            <select :id="`${formFieldId}-slm-scope`" v-model="slmForm.scope" class="select select-bordered select-sm w-full">
              <option value="managed">{{ tr("仅系统业务索引（推荐）") }}</option>
              <option value="all">{{ tr("集群全部索引 (*)") }}</option>
              <option value="selected">{{ tr("手动勾选索引或自定义通配符模式") }}</option>
            </select>
          </fieldset>

          <div v-if="slmForm.scope === 'selected'" class="space-y-2 rounded-box border border-base-300 p-3">
            <div class="flex flex-wrap items-center gap-2">
              <input
                v-model="slmCustomPattern"
                type="text"
                maxlength="255"
                class="input input-bordered input-xs flex-1 font-mono"
                :placeholder="tr(&quot;输入索引名或通配符，如 network-mapping-*&quot;)"
                @keyup.enter="addSlmCustomPattern"
              />
              <button type="button" class="btn btn-outline btn-xs" @click="addSlmCustomPattern">{{ tr("添加模式") }}</button>
            </div>
            <div v-if="slmCustomOnlyPatterns.length > 0" class="flex flex-wrap gap-1.5">
              <span
                v-for="pattern in slmCustomOnlyPatterns"
                :key="pattern"
                class="badge badge-outline badge-sm gap-1 font-mono"
              >
                {{ pattern }}
                <button type="button" class="hover:text-error" @click="toggleSlmIndex(pattern)">×</button>
              </span>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <input
                v-model="slmIndexSearch"
                type="search"
                class="input input-bordered input-xs w-52"
                :placeholder="tr(&quot;筛选集群索引或数据流&quot;)"
              />
              <div class="flex items-center gap-1.5 text-xs">
                <span class="text-base-content/65">{{ tr("已选 {0} 项", [slmForm.selectedIndices.length]) }}</span>
                <button type="button" class="btn btn-ghost btn-xs" @click="selectManagedSlmIndices">{{ tr("仅选系统索引") }}</button>
                <button type="button" class="btn btn-ghost btn-xs" @click="clearSelectedSlmIndices">{{ tr("清空") }}</button>
                <button type="button" class="btn btn-ghost btn-xs" :disabled="clusterIndicesLoading" @click="loadClusterIndices({ force: true })">{{ tr("刷新") }}</button>
              </div>
            </div>
            <div v-if="clusterIndicesLoading" class="py-3"><div class="skeleton h-24 w-full"></div></div>
            <div v-else class="max-h-40 space-y-1 overflow-y-auto pr-1 text-xs">
              <label
                v-for="item in filteredSlmClusterIndices"
                :key="item.name"
                class="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 hover:bg-base-200/70"
              >
                <span class="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs"
                    :checked="slmForm.selectedIndices.includes(item.name)"
                    @change="toggleSlmIndex(item.name)"
                  />
                  <span class="truncate font-mono">{{ item.name }}</span>
                </span>
                <span class="flex shrink-0 items-center gap-1">
                  <span v-if="item.managed" class="badge badge-neutral badge-xs">{{ tr("系统索引") }}</span>
                  <span v-if="item.isDataStream" class="badge badge-info badge-xs">{{ tr("数据流") }}</span>
                </span>
              </label>
            </div>
          </div>
        </div>

        <!-- Snapshot options -->
        <div class="flex flex-wrap gap-x-5 gap-y-2 text-xs">
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="slmForm.ignoreUnavailable" type="checkbox" class="checkbox checkbox-xs" />
            <span>{{ tr("忽略不可用索引 (ignore_unavailable)") }}</span>
          </label>
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="slmForm.includeGlobalState" type="checkbox" class="checkbox checkbox-xs" />
            <span>{{ tr("包含集群全局状态 (include_global_state)") }}</span>
          </label>
          <label class="flex cursor-pointer items-center gap-2">
            <input v-model="slmForm.partial" type="checkbox" class="checkbox checkbox-xs" />
            <span>{{ tr("允许部分分片成功 (partial)") }}</span>
          </label>
        </div>

        <!-- Retention settings -->
        <div class="space-y-3 rounded-box border border-base-300 bg-base-200/40 p-3">
          <label class="flex cursor-pointer items-center justify-between gap-2">
            <div>
              <div class="text-sm font-medium">{{ tr("保留期自动清理规则 (retention)") }}</div>
              <div class="text-xs text-base-content/60">{{ tr("由 Elasticsearch SLM 按周期自动清理超出保留期的历史快照。") }}</div>
            </div>
            <input v-model="slmForm.retentionEnabled" type="checkbox" class="toggle toggle-sm" />
          </label>
          <div v-if="slmForm.retentionEnabled" class="grid gap-3 sm:grid-cols-3">
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend">{{ tr("过期时长 (expire_after)") }}</legend>
              <input v-model="slmForm.expireAfter" type="text" maxlength="32" class="input input-bordered input-sm w-full font-mono" placeholder="30d" />
              <div class="mt-1 flex flex-wrap gap-1">
                <button v-for="d in ['7d', '14d', '30d', '90d']" :key="d" type="button" class="btn btn-ghost btn-xs font-mono" @click="slmForm.expireAfter = d">{{ d }}</button>
              </div>
            </fieldset>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend">{{ tr("最少保留数 (min_count)") }}</legend>
              <input v-model="slmForm.minCount" type="number" min="1" max="100000" class="input input-bordered input-sm w-full font-mono" placeholder="7" />
            </fieldset>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend">{{ tr("最多保留数 (max_count)") }}</legend>
              <input v-model="slmForm.maxCount" type="number" min="1" max="100000" class="input input-bordered input-sm w-full font-mono" placeholder="60" />
            </fieldset>
          </div>
        </div>

        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-slm-remark`">{{ tr("策略备注") }}</label></legend>
          <input
            :id="`${formFieldId}-slm-remark`"
            v-model="slmForm.remark"
            type="text"
            maxlength="500"
            class="input input-bordered input-sm w-full"
            :placeholder="tr(&quot;例如：生产环境每日凌晨业务索引定时备份&quot;)"
          />
        </fieldset>
      </div>

      <div class="modal-action">
        <form method="dialog"><button class="btn btn-ghost" :disabled="slmSubmitting">{{ tr("取消") }}</button></form>
        <button class="btn btn-neutral" :disabled="slmSubmitting || restoreActive" @click="submitSlmPolicy">
          <span v-if="slmSubmitting" class="loading loading-spinner loading-sm"></span>
          {{ tr("保存策略") }}
        </button>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>

  <!-- SLM Policy Detail Modal -->
  <dialog ref="slmDetailDialog" class="modal">
    <div class="modal-box max-h-[90vh] max-w-3xl overflow-y-auto p-0">
      <div class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-base-300 bg-base-100 px-5 py-4">
        <div>
          <h3 class="text-lg font-semibold">{{ tr("SLM 定时快照策略详情") }}</h3>
          <p v-if="selectedSlmPolicy" class="mt-0.5 font-mono text-xs text-base-content/60">{{ selectedSlmPolicy.name }}</p>
        </div>
        <div class="flex items-center gap-2">
          <button
            v-if="selectedSlmPolicy"
            type="button"
            class="btn btn-outline btn-sm"
            :disabled="restoreActive || slmSubmitting"
            @click="openEditSlmPolicyDialog(selectedSlmPolicy)"
          >
            {{ tr("编辑策略") }}
          </button>
          <button
            v-if="selectedSlmPolicy"
            type="button"
            class="btn btn-neutral btn-sm"
            :disabled="restoreActive || slmSubmitting"
            @click="executeSlmPolicy(selectedSlmPolicy)"
          >
            {{ tr("立即执行") }}
          </button>
          <form method="dialog"><button class="btn btn-ghost btn-sm">{{ tr("关闭") }}</button></form>
        </div>
      </div>

      <div v-if="selectedSlmPolicy" class="space-y-4 p-5 text-sm">
        <div class="grid gap-3 rounded-box bg-base-200/50 p-3 text-xs sm:grid-cols-2">
          <div><span class="text-base-content/60">{{ tr("目标仓库：") }}</span><code class="font-mono">{{ selectedSlmPolicy.repository || '--' }}</code></div>
          <div><span class="text-base-content/60">{{ tr("版本：") }}</span><span>{{ selectedSlmPolicy.version ?? '--' }}</span></div>
          <div><span class="text-base-content/60">{{ tr("快照模板：") }}</span><code class="font-mono">{{ selectedSlmPolicy.snapshotName || '--' }}</code></div>
          <div><span class="text-base-content/60">{{ tr("调度计划：") }}</span><code class="font-mono">{{ selectedSlmPolicy.schedule || '--' }}</code></div>
          <div><span class="text-base-content/60">{{ tr("下次执行：") }}</span><span>{{ selectedSlmPolicy.nextExecutionMillis ? formatMillis(selectedSlmPolicy.nextExecutionMillis) : formatTime(selectedSlmPolicy.nextExecution) }}</span></div>
          <div><span class="text-base-content/60">{{ tr("修改时间：") }}</span><span>{{ selectedSlmPolicy.modifiedDateMillis ? formatMillis(selectedSlmPolicy.modifiedDateMillis) : formatTime(selectedSlmPolicy.modifiedDate) }}</span></div>
          <div class="sm:col-span-2"><span class="text-base-content/60">{{ tr("保留规则：") }}</span><span>{{ formatSlmRetention(selectedSlmPolicy.retention) }}</span></div>
          <div v-if="selectedSlmPolicy.config?.metadata?.remark" class="sm:col-span-2">
            <span class="text-base-content/60">{{ tr("备注：") }}</span><span>{{ selectedSlmPolicy.config.metadata.remark }}</span>
          </div>
        </div>

        <div v-if="selectedSlmPolicy.stats" class="grid gap-3 sm:grid-cols-4">
          <div class="rounded-box border border-base-300 p-2.5 text-xs">
            <div class="text-base-content/60">{{ tr("成功快照") }}</div>
            <div class="mt-1 text-base font-semibold text-success">{{ selectedSlmPolicy.stats.snapshotsTaken }}</div>
          </div>
          <div class="rounded-box border border-base-300 p-2.5 text-xs">
            <div class="text-base-content/60">{{ tr("失败快照") }}</div>
            <div class="mt-1 text-base font-semibold" :class="selectedSlmPolicy.stats.snapshotsFailed > 0 ? 'text-error' : ''">{{ selectedSlmPolicy.stats.snapshotsFailed }}</div>
          </div>
          <div class="rounded-box border border-base-300 p-2.5 text-xs">
            <div class="text-base-content/60">{{ tr("已清理快照") }}</div>
            <div class="mt-1 text-base font-semibold">{{ selectedSlmPolicy.stats.snapshotsDeleted }}</div>
          </div>
          <div class="rounded-box border border-base-300 p-2.5 text-xs">
            <div class="text-base-content/60">{{ tr("清理失败") }}</div>
            <div class="mt-1 text-base font-semibold">{{ selectedSlmPolicy.stats.snapshotDeletionFailures }}</div>
          </div>
        </div>

        <div>
          <h4 class="mb-1.5 text-xs font-semibold text-base-content/70">{{ tr("快照配置 (config)") }}</h4>
          <div class="mb-2 flex flex-wrap gap-2 text-xs">
            <span class="badge badge-outline badge-xs">ignore_unavailable: {{ String(selectedSlmPolicy.config?.ignore_unavailable ?? true) }}</span>
            <span class="badge badge-outline badge-xs">include_global_state: {{ String(selectedSlmPolicy.config?.include_global_state ?? false) }}</span>
            <span class="badge badge-outline badge-xs">partial: {{ String(selectedSlmPolicy.config?.partial ?? false) }}</span>
          </div>
          <div class="max-h-36 overflow-auto rounded-box border border-base-300 p-2.5 font-mono text-xs">
            <div v-for="idx in slmPolicyIndicesList(selectedSlmPolicy)" :key="idx">{{ idx }}</div>
            <div v-if="slmPolicyIndicesList(selectedSlmPolicy).length === 0" class="text-base-content/60">* ({{ tr("全部索引") }})</div>
          </div>
        </div>

        <div v-if="selectedSlmPolicy.lastSuccess || selectedSlmPolicy.lastFailure || selectedSlmPolicy.inProgress" class="space-y-2 text-xs">
          <div v-if="selectedSlmPolicy.inProgress" class="rounded-box border border-info/30 bg-info/5 p-3">
            <div class="font-semibold text-info">{{ tr("正在执行") }}</div>
            <div class="mt-1 font-mono">{{ selectedSlmPolicy.inProgress.name }} ({{ selectedSlmPolicy.inProgress.state || 'IN_PROGRESS' }})</div>
          </div>
          <div v-if="selectedSlmPolicy.lastSuccess" class="rounded-box border border-success/30 bg-success/5 p-3">
            <div class="font-semibold text-success">{{ tr("最近成功") }}</div>
            <div class="mt-1 font-mono">{{ selectedSlmPolicy.lastSuccess.snapshot_name }} · {{ formatMillis(selectedSlmPolicy.lastSuccess.time) }}</div>
          </div>
          <div v-if="selectedSlmPolicy.lastFailure" class="rounded-box border border-error/30 bg-error/5 p-3">
            <div class="font-semibold text-error">{{ tr("最近失败") }}</div>
            <div class="mt-1 font-mono">{{ selectedSlmPolicy.lastFailure.snapshot_name || '--' }} · {{ formatMillis(selectedSlmPolicy.lastFailure.time) }}</div>
            <div v-if="selectedSlmPolicy.lastFailure.details" class="mt-1 whitespace-pre-wrap break-words text-error/85">{{ selectedSlmPolicy.lastFailure.details }}</div>
          </div>
        </div>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>

  <!-- Online Restore Modal (strictly requires ES restore mode; only close_and_restore or rename_restore) -->
  <dialog ref="restoreDialog" class="modal">
    <div class="modal-box max-h-[90vh] max-w-3xl overflow-y-auto">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 class="text-lg font-semibold">{{ tr("Elasticsearch 在线恢复") }}</h3>
          <p v-if="restoreTarget" class="mt-0.5 font-mono text-xs text-base-content/65">
            {{ restoreTarget.repository }} / {{ restoreTarget.snapshot }}
          </p>
        </div>
        <form method="dialog"><button class="btn btn-ghost btn-sm" :disabled="onlineRestoreSubmitting">{{ tr("关闭") }}</button></form>
      </div>

      <div v-if="!restoreActive" role="alert" class="alert alert-error mt-4 text-sm">
        <span>{{ tr("执行在线恢复前必须先进入 Elasticsearch 备份恢复模式。") }}</span>
      </div>

      <div class="mt-4 space-y-4">
        <div>
          <div class="mb-2 text-sm font-semibold">{{ tr("1. 选择恢复方式（仅支持以下两种）") }}</div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label
              class="cursor-pointer rounded-box border p-3 transition-colors"
              :class="onlineRestoreForm.mode === 'rename_restore' ? 'border-primary bg-primary/5' : 'border-base-300'"
            >
              <div class="flex items-center gap-2">
                <input v-model="onlineRestoreForm.mode" type="radio" value="rename_restore" class="radio radio-primary radio-sm" />
                <span class="font-medium">{{ tr("重命名恢复（推荐演练）") }}</span>
              </div>
              <p class="mt-1.5 text-xs text-base-content/70">
                {{ tr("不关闭也不覆盖现有索引，按重命名规则恢复为全新独立索引；支持恢复数据流底层索引。") }}
              </p>
            </label>
            <label
              class="cursor-pointer rounded-box border p-3 transition-colors"
              :class="onlineRestoreForm.mode === 'close_and_restore' ? 'border-warning bg-warning/10' : 'border-base-300'"
            >
              <div class="flex items-center gap-2">
                <input v-model="onlineRestoreForm.mode" type="radio" value="close_and_restore" class="radio radio-warning radio-sm" />
                <span class="font-medium">{{ tr("关闭索引后恢复（原位）") }}</span>
              </div>
              <p class="mt-1.5 text-xs text-base-content/70">
                {{ tr("自动关闭当前已打开的同名常规索引，再原位恢复快照数据（不删除索引；数据流 .ds-* 索引不支持关闭原位恢复）。") }}
              </p>
            </label>
          </div>
        </div>

        <!-- Rename rules when rename_restore -->
        <div v-if="onlineRestoreForm.mode === 'rename_restore'" class="space-y-3 rounded-box border border-base-300 bg-base-200/40 p-3">
          <div class="flex items-center justify-between gap-2">
            <span class="text-sm font-medium">{{ tr("重命名规则") }}</span>
            <label class="flex cursor-pointer items-center gap-2 text-xs">
              <input v-model="onlineRestoreForm.customRename" type="checkbox" class="toggle toggle-xs" />
              <span>{{ tr("自定义正则") }}</span>
            </label>
          </div>
          <div v-if="!onlineRestoreForm.customRename">
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${formFieldId}-rename-prefix`">{{ tr("新索引前缀") }}</label></legend>
              <input
                :id="`${formFieldId}-rename-prefix`"
                v-model="onlineRestoreForm.renamePrefix"
                type="text"
                maxlength="64"
                class="input input-bordered input-sm w-full font-mono"
                placeholder="restored-20261224-"
              />
              <div class="label text-xs text-base-content/60">
                {{ tr("等价正则：rename_pattern = (.+)，rename_replacement = {0}", [effectiveRenameReplacement]) }}
              </div>
            </fieldset>
          </div>
          <div v-else class="grid gap-3 sm:grid-cols-2">
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend">rename_pattern</legend>
              <input v-model="onlineRestoreForm.renamePattern" type="text" maxlength="200" class="input input-bordered input-sm w-full font-mono" placeholder="(.+)" />
            </fieldset>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend">rename_replacement</legend>
              <input v-model="onlineRestoreForm.renameReplacement" type="text" maxlength="200" class="input input-bordered input-sm w-full font-mono" placeholder="restored-$1" />
            </fieldset>
          </div>
          <div v-if="renamePreviewSamples.length > 0" class="rounded-box bg-base-100 p-2.5 text-xs">
            <div class="mb-1 font-medium text-base-content/70">{{ tr("重命名预览（示例前 5 个）") }}</div>
            <div v-for="sample in renamePreviewSamples" :key="sample.original" class="truncate font-mono">
              <span class="text-base-content/60">{{ sample.original }}</span>
              <span class="mx-1.5 text-primary">→</span>
              <span>{{ sample.renamed || '--' }}</span>
            </div>
          </div>
        </div>

        <!-- Scope selection -->
        <div class="space-y-2">
          <div class="text-sm font-semibold">{{ tr("2. 选择恢复索引范围") }}</div>
          <div class="flex flex-wrap gap-4 text-sm">
            <label class="flex cursor-pointer items-center gap-2">
              <input v-model="onlineRestoreForm.scope" type="radio" value="managed" class="radio radio-sm" />
              <span>{{ tr("系统业务常规索引（推荐）") }}</span>
            </label>
            <label class="flex cursor-pointer items-center gap-2">
              <input v-model="onlineRestoreForm.scope" type="radio" value="selected" class="radio radio-sm" />
              <span>{{ tr("手动勾选快照中的索引") }}</span>
            </label>
          </div>

          <div v-if="onlineRestoreForm.scope === 'selected'" class="rounded-box border border-base-300 p-3">
            <div v-if="onlineRestoreLoadingIndices" class="py-4"><div class="skeleton h-28 w-full"></div></div>
            <template v-else>
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <input
                  v-model="restoreIndexSearch"
                  type="search"
                  class="input input-bordered input-xs w-56"
                  :placeholder="tr(&quot;筛选索引名&quot;)"
                />
                <div class="flex items-center gap-2 text-xs">
                  <span class="text-base-content/65">{{ tr("已选 {0} 个", [onlineRestoreForm.selectedIndices.length]) }}</span>
                  <button type="button" class="btn btn-ghost btn-xs" @click="selectManagedRestoreIndices">{{ tr("仅选系统索引") }}</button>
                  <button type="button" class="btn btn-ghost btn-xs" @click="clearSelectedRestoreIndices">{{ tr("清空") }}</button>
                </div>
              </div>
              <div class="max-h-48 space-y-1 overflow-y-auto pr-1 text-xs">
                <label
                  v-for="item in filteredRestoreIndices"
                  :key="item.name"
                  class="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-base-200/70"
                  :class="onlineRestoreForm.mode === 'close_and_restore' && item.isDataStreamBacking ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      class="checkbox checkbox-xs"
                      :checked="onlineRestoreForm.selectedIndices.includes(item.name)"
                      :disabled="onlineRestoreForm.mode === 'close_and_restore' && item.isDataStreamBacking"
                      @change="toggleRestoreIndex(item.name)"
                    />
                    <span class="truncate font-mono">{{ item.name }}</span>
                  </span>
                  <span class="flex shrink-0 items-center gap-1">
                    <span v-if="item.managed" class="badge badge-neutral badge-xs">{{ tr("系统索引") }}</span>
                    <span v-if="item.isDataStreamBacking" class="badge badge-ghost badge-xs">{{ tr("数据流底层") }}</span>
                  </span>
                </label>
              </div>
            </template>
          </div>
        </div>

        <label class="flex cursor-pointer items-center gap-2 text-sm">
          <input v-model="onlineRestoreForm.includeAliases" type="checkbox" class="checkbox checkbox-sm" />
          <span>{{ tr("恢复原索引别名 (include_aliases，重命名恢复通常建议关闭)") }}</span>
        </label>

        <fieldset class="fieldset min-w-0 w-full">
          <legend class="fieldset-legend"><label :for="`${formFieldId}-restore-remark`">{{ tr("操作备注") }}</label></legend>
          <input
            :id="`${formFieldId}-restore-remark`"
            v-model="onlineRestoreForm.remark"
            type="text"
            maxlength="500"
            class="input input-bordered input-sm w-full"
            :placeholder="tr(&quot;例如：演练核对 2026-08-28 快照数据&quot;)"
          />
        </fieldset>
      </div>

      <div class="modal-action">
        <form method="dialog"><button class="btn btn-ghost" :disabled="onlineRestoreSubmitting">{{ tr("取消") }}</button></form>
        <button
          class="btn"
          :class="onlineRestoreForm.mode === 'close_and_restore' ? 'btn-warning' : 'btn-neutral'"
          :disabled="!restoreActive || onlineRestoreSubmitting || onlineRestoreLoadingIndices"
          @click="submitOnlineRestore"
        >
          <span v-if="onlineRestoreSubmitting" class="loading loading-spinner loading-sm"></span>
          {{ tr("提交在线恢复") }}
        </button>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>

  <!-- Recovery Status Details Modal -->
  <dialog ref="recoveryDialog" class="modal" @close="closeRecoveryDialog">
    <div class="modal-box max-h-[90vh] max-w-6xl overflow-y-auto p-0">
      <div class="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-base-300 bg-base-100 px-5 py-4">
        <div>
          <div class="flex items-center gap-2">
            <h3 class="text-lg font-semibold">{{ tr("Elasticsearch 恢复状态明细") }}</h3>
            <span v-if="recoveryData?.clusterStatus" class="badge badge-sm" :class="clusterHealthClass(recoveryData.clusterStatus)">
              {{ tr("集群：") }}{{ recoveryData.clusterStatus }}
            </span>
          </div>
          <p class="mt-0.5 text-xs text-base-content/60">{{ tr("实时展示 Elasticsearch /_recovery 索引与分片级恢复阶段、字节进度、文件数与耗时。") }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <label class="flex cursor-pointer items-center gap-1.5 text-xs">
            <input v-model="recoveryAutoRefresh" type="checkbox" class="toggle toggle-xs" />
            <span>{{ tr("每 3 秒自动刷新") }}</span>
          </label>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="recoveryLoading" @click="loadRecoveryStatus()">
            <span v-if="recoveryLoading" class="loading loading-spinner loading-xs"></span>
            {{ tr("刷新") }}
          </button>
          <form method="dialog"><button class="btn btn-ghost btn-sm">{{ tr("关闭") }}</button></form>
        </div>
      </div>

      <div class="space-y-4 p-5">
        <!-- Filter bar -->
        <div class="flex flex-col gap-2 rounded-box border border-base-300 bg-base-200/40 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <label class="flex cursor-pointer items-center gap-1.5">
              <input v-model="recoverySnapshotOnly" type="checkbox" class="checkbox checkbox-xs" @change="loadRecoveryStatus()" />
              <span>{{ tr("仅显示快照恢复 (SNAPSHOT)") }}</span>
            </label>
            <label class="flex cursor-pointer items-center gap-1.5">
              <input v-model="recoveryActiveOnly" type="checkbox" class="checkbox checkbox-xs" @change="loadRecoveryStatus()" />
              <span>{{ tr("仅显示进行中分片") }}</span>
            </label>
          </div>
          <div class="flex items-center gap-2">
            <input
              v-model="recoveryIndicesFilter"
              type="search"
              class="input input-bordered input-xs w-64 font-mono"
              :placeholder="tr(&quot;按索引名过滤（逗号分隔，留空查全部）&quot;)"
              @keyup.enter="loadRecoveryStatus()"
            />
            <button type="button" class="btn btn-neutral btn-xs" :disabled="recoveryLoading" @click="loadRecoveryStatus()">{{ tr("查询") }}</button>
          </div>
        </div>

        <div v-if="recoveryError" role="alert" class="alert alert-error text-sm">
          <span>{{ recoveryError }}</span>
        </div>
        <div v-else-if="recoveryLoading && !recoveryData" class="py-6"><div class="skeleton h-48 w-full"></div></div>
        <template v-else-if="recoveryData">
          <!-- Summary stats -->
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("涉及索引 / 分片") }}</div>
              <div class="mt-1 text-lg font-semibold">{{ recoveryData.summary.totalIndices }} / {{ recoveryData.summary.totalShards }}</div>
            </div>
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("已完成 / 恢复中分片") }}</div>
              <div class="mt-1 text-lg font-semibold">
                <span class="text-success">{{ recoveryData.summary.doneShards }}</span>
                /
                <span :class="recoveryData.summary.activeShards > 0 ? 'text-warning' : ''">{{ recoveryData.summary.activeShards }}</span>
              </div>
            </div>
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("字节恢复进度") }}</div>
              <div class="mt-1 text-sm font-semibold">
                {{ formatBytes(recoveryData.summary.recoveredBytes) }} / {{ formatBytes(recoveryData.summary.totalBytes) }}
                ({{ recoveryData.summary.bytesPercent }}%)
              </div>
              <progress class="progress progress-primary mt-1.5 w-full" :value="recoveryData.summary.bytesPercent" max="100"></progress>
            </div>
            <div class="rounded-box bg-base-200 p-3">
              <div class="text-xs text-base-content/60">{{ tr("文件恢复进度") }}</div>
              <div class="mt-1 text-sm font-semibold">
                {{ recoveryData.summary.recoveredFiles }} / {{ recoveryData.summary.totalFiles }}
                ({{ recoveryData.summary.filesPercent }}%)
              </div>
            </div>
          </div>

          <EmptyState
            v-if="recoveryData.indices.length === 0"
            :title="tr(&quot;暂无匹配的恢复记录&quot;)"
            :message="recoverySnapshotOnly ? tr(&quot;当前未检测到 SNAPSHOT 类型的恢复分片，可取消勾选「仅显示快照恢复」查看全部索引恢复记录。&quot;) : tr(&quot;集群当前没有返回恢复记录。&quot;)"
          />
          <div v-else class="space-y-3">
            <div
              v-for="idx in recoveryData.indices"
              :key="idx.index"
              class="overflow-hidden rounded-box border border-base-300"
            >
              <button
                type="button"
                class="flex w-full flex-wrap items-center justify-between gap-2 bg-base-200/50 px-4 py-2.5 text-left hover:bg-base-200"
                @click="toggleRecoveryIndex(idx.index)"
              >
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <span class="font-mono text-xs font-semibold">{{ idx.index }}</span>
                  <span v-if="idx.healthStatus" class="badge badge-xs" :class="clusterHealthClass(idx.healthStatus)">{{ idx.healthStatus }}</span>
                  <span class="badge badge-xs" :class="recoveryStageInfo(idx.stageSummary).class">{{ recoveryStageInfo(idx.stageSummary).label }}</span>
                  <span v-if="idx.sourceSnapshot" class="text-xs text-base-content/60 font-mono">
                    {{ idx.sourceRepository }} / {{ idx.sourceSnapshot }}
                  </span>
                </div>
                <div class="flex flex-wrap items-center gap-3 text-xs text-base-content/75">
                  <span>{{ tr("分片：{0} / {1}", [idx.shardsDone, idx.shardsTotal]) }}</span>
                  <span>{{ formatBytes(idx.bytesRecovered) }} / {{ formatBytes(idx.bytesTotal) }} ({{ idx.bytesPercent }}%)</span>
                  <span>{{ formatDurationMs(idx.totalTimeInMillis) }}</span>
                  <span class="text-base-content/50">{{ expandedRecoveryIndices.has(idx.index) ? '▾' : '▸' }}</span>
                </div>
              </button>
              <div v-if="expandedRecoveryIndices.has(idx.index) || idx.shardsActive > 0" class="overflow-x-auto border-t border-base-300">
                <table class="table table-xs">
                  <thead>
                    <tr>
                      <th>{{ tr("分片") }}</th>
                      <th>{{ tr("类型") }}</th>
                      <th>{{ tr("阶段") }}</th>
                      <th>{{ tr("目标节点") }}</th>
                      <th>{{ tr("源快照 / 源索引") }}</th>
                      <th>{{ tr("字节进度") }}</th>
                      <th>{{ tr("文件进度") }}</th>
                      <th>{{ tr("Translog") }}</th>
                      <th>{{ tr("耗时") }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="shard in idx.shards" :key="`${idx.index}-${shard.id}-${shard.primary}`">
                      <td class="font-mono text-xs">#{{ shard.id }} ({{ shard.primary ? 'P' : 'R' }})</td>
                      <td class="font-mono text-xs">{{ shard.recoveryType }}</td>
                      <td><span class="badge badge-xs" :class="recoveryStageInfo(shard.stage).class">{{ recoveryStageInfo(shard.stage).label }}</span></td>
                      <td class="font-mono text-xs">{{ shard.targetNodeName || '--' }}</td>
                      <td class="max-w-xs truncate font-mono text-xs">
                        {{ shard.sourceSnapshot ? `${shard.sourceSnapshot} (${shard.sourceIndex || '--'})` : '--' }}
                      </td>
                      <td class="whitespace-nowrap text-xs">{{ formatBytes(shard.bytesRecovered) }} / {{ formatBytes(shard.bytesTotal) }} ({{ shard.bytesPercent }})</td>
                      <td class="whitespace-nowrap text-xs">{{ shard.filesRecovered }} / {{ shard.filesTotal }} ({{ shard.filesPercent }})</td>
                      <td class="whitespace-nowrap text-xs">{{ shard.translogRecovered }} / {{ shard.translogTotal }} ({{ shard.translogPercent }})</td>
                      <td class="whitespace-nowrap text-xs">{{ formatDurationMs(shard.totalTimeInMillis) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>

  <!-- Snapshot Detail Modal -->
  <dialog ref="detailDialog" class="modal">
    <div class="modal-box max-h-[90vh] max-w-5xl overflow-y-auto p-0">
      <div class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-base-300 bg-base-100 px-5 py-4">
        <div>
          <h3 class="text-lg font-semibold">{{ tr("Elasticsearch 快照明细") }}</h3>
          <p v-if="selectedSnapshotDetail" class="mt-0.5 font-mono text-xs text-base-content/60">
            {{ selectedSnapshotDetail.repository }} / {{ selectedSnapshotDetail.snapshot }}
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            v-if="selectedSnapshotDetail"
            type="button"
            class="btn btn-outline btn-warning btn-sm"
            :disabled="!restoreActive || !isRestorableSnapshot(selectedSnapshotDetail)"
            @click="openOnlineRestoreDialog(selectedSnapshotDetail)"
          >
            {{ tr("在线恢复") }}
          </button>
          <form method="dialog"><button class="btn btn-ghost btn-sm">{{ tr("关闭") }}</button></form>
        </div>
      </div>

      <div v-if="detailLoading" class="p-6"><div class="skeleton h-64 w-full"></div></div>
      <div v-else-if="selectedSnapshotDetail" class="space-y-5 p-5">
        <div role="note" class="rounded-box border border-base-300 bg-base-200/60 p-3 text-xs text-base-content/75">
          {{ tr("安全边界：系统禁止删除快照；在线恢复必须先进入「ES 备份恢复模式」，且仅支持「关闭索引后恢复」或「重命名恢复」两种方式。") }}
        </div>

        <div class="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div class="rounded-box bg-base-200 p-3">
            <div class="text-xs text-base-content/60">{{ tr("状态") }}</div>
            <div class="mt-1"><span class="badge badge-sm" :class="snapshotStateInfo(selectedSnapshotDetail.state).class">{{ snapshotStateInfo(selectedSnapshotDetail.state).label }}</span></div>
          </div>
          <div class="rounded-box bg-base-200 p-3">
            <div class="text-xs text-base-content/60">{{ tr("分片统计") }}</div>
            <div class="mt-1 font-medium">{{ selectedSnapshotDetail.shards?.successful ?? 0 }} / {{ selectedSnapshotDetail.shards?.total ?? 0 }} ({{ tr("失败") }} {{ selectedSnapshotDetail.shards?.failed ?? 0 }})</div>
          </div>
          <div class="rounded-box bg-base-200 p-3">
            <div class="text-xs text-base-content/60">{{ tr("总大小 / 增量大小") }}</div>
            <div class="mt-1 font-medium">
              {{ selectedSnapshotDetail.stats ? `${formatBytes(selectedSnapshotDetail.stats.totalSizeInBytes)} / ${formatBytes(selectedSnapshotDetail.stats.incrementalSizeInBytes)}` : '--' }}
            </div>
          </div>
          <div class="rounded-box bg-base-200 p-3">
            <div class="text-xs text-base-content/60">{{ tr("耗时 / ES 版本") }}</div>
            <div class="mt-1 font-medium">{{ formatDurationMs(selectedSnapshotDetail.durationInMillis) }} · {{ selectedSnapshotDetail.version || '--' }}</div>
          </div>
        </div>

        <div class="grid gap-2 rounded-box border border-base-300 p-3 text-xs sm:grid-cols-2">
          <div><span class="text-base-content/60">UUID：</span><span class="break-all font-mono">{{ selectedSnapshotDetail.uuid || '--' }}</span></div>
          <div><span class="text-base-content/60">{{ tr("包含全局状态：") }}</span><span>{{ selectedSnapshotDetail.includeGlobalState ? tr("是") : tr("否") }}</span></div>
          <div><span class="text-base-content/60">{{ tr("开始时间：") }}</span><span>{{ formatMillis(selectedSnapshotDetail.startTimeInMillis) }}</span></div>
          <div><span class="text-base-content/60">{{ tr("完成时间：") }}</span><span>{{ formatMillis(selectedSnapshotDetail.endTimeInMillis) }}</span></div>
          <div v-if="selectedSnapshotDetail.metadata?.remark" class="sm:col-span-2">
            <span class="text-base-content/60">{{ tr("备注：") }}</span><span>{{ selectedSnapshotDetail.metadata.remark }}</span>
          </div>
          <div v-if="selectedSnapshotDetail.reason" class="sm:col-span-2 text-error">
            <span class="font-medium">{{ tr("失败原因：") }}</span><span>{{ selectedSnapshotDetail.reason }}</span>
          </div>
        </div>

        <!-- Managed Index Coverage -->
        <div>
          <h4 class="mb-2 text-sm font-semibold">{{ tr("系统业务索引覆盖核对") }}</h4>
          <div class="overflow-x-auto rounded-box border border-base-300">
            <table class="table table-sm">
              <thead>
                <tr>
                  <th>{{ tr("索引用途") }}</th>
                  <th>{{ tr("配置模式") }}</th>
                  <th>{{ tr("覆盖状态") }}</th>
                  <th>{{ tr("命中的索引 / 数据流") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="cov in selectedSnapshotDetail.managedCoverage || []" :key="cov.pattern">
                  <td class="text-xs font-medium">{{ cov.label }}</td>
                  <td class="font-mono text-xs">{{ cov.pattern }}</td>
                  <td>
                    <span class="badge badge-xs" :class="cov.covered ? 'badge-success' : 'badge-warning'">
                      {{ cov.covered ? tr("已覆盖") : tr("未包含") }}
                    </span>
                  </td>
                  <td class="max-w-xs break-all font-mono text-xs text-base-content/70">
                    {{ (cov.matchedNames || []).length ? cov.matchedNames.join(', ') : '--' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Per-index storage stats or plain index list -->
        <div>
          <h4 class="mb-2 text-sm font-semibold">
            {{ tr("包含的索引明细（共 {0} 个索引，{1} 个数据流）", [selectedSnapshotDetail.indices?.length || 0, selectedSnapshotDetail.dataStreams?.length || 0]) }}
          </h4>
          <div v-if="(selectedSnapshotDetail.stats?.indicesStats || []).length > 0" class="max-h-64 overflow-auto rounded-box border border-base-300">
            <table class="table table-xs table-pin-rows">
              <thead>
                <tr>
                  <th>{{ tr("索引名称") }}</th>
                  <th>{{ tr("归属") }}</th>
                  <th>{{ tr("分片") }}</th>
                  <th>{{ tr("总大小") }}</th>
                  <th>{{ tr("增量大小") }}</th>
                  <th>{{ tr("文件数") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="idx in selectedSnapshotDetail.stats.indicesStats" :key="idx.index">
                  <td class="font-mono text-xs">{{ idx.index }}</td>
                  <td><span class="badge badge-xs" :class="idx.managed ? 'badge-neutral' : 'badge-ghost'">{{ idx.managed ? tr("系统索引") : tr("其他") }}</span></td>
                  <td class="text-xs">{{ idx.shardsDone }} / {{ idx.shardsTotal }}</td>
                  <td class="text-xs">{{ formatBytes(idx.totalSizeInBytes) }}</td>
                  <td class="text-xs">{{ formatBytes(idx.incrementalSizeInBytes) }}</td>
                  <td class="text-xs">{{ idx.totalFileCount }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="max-h-48 overflow-auto rounded-box border border-base-300 p-3 font-mono text-xs">
            <div v-for="name in selectedSnapshotDetail.indices || []" :key="name">{{ name }}</div>
            <div v-if="!(selectedSnapshotDetail.indices || []).length" class="text-base-content/60">--</div>
          </div>
          <div v-if="(selectedSnapshotDetail.dataStreams || []).length > 0" class="mt-2 text-xs text-base-content/70">
            <strong>{{ tr("数据流：") }}</strong><span class="font-mono">{{ selectedSnapshotDetail.dataStreams.join(', ') }}</span>
          </div>
        </div>

        <!-- Failures if any -->
        <div v-if="(selectedSnapshotDetail.failures || []).length > 0">
          <h4 class="mb-2 text-sm font-semibold text-error">{{ tr("分片失败明细 ({0})", [selectedSnapshotDetail.failures.length]) }}</h4>
          <pre class="max-h-48 overflow-auto rounded-box bg-neutral p-3 text-xs text-neutral-content">{{ JSON.stringify(selectedSnapshotDetail.failures, null, 2) }}</pre>
        </div>

        <!-- Read-only Restore Reference Commands -->
        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <h4 class="text-sm font-semibold">{{ tr("参考恢复命令（仅作只读参考）") }}</h4>
            <button type="button" class="btn btn-ghost btn-xs" @click="copyText(detailRestoreCommands)">{{ tr("复制命令") }}</button>
          </div>
          <pre class="overflow-x-auto rounded-box bg-neutral p-3 text-xs text-neutral-content"><code>{{ detailRestoreCommands }}</code></pre>
        </div>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭") }}</button></form>
  </dialog>

  <!-- Detailed Operation Documentation Modal -->
  <dialog ref="guideDialog" class="modal">
    <div class="modal-box max-h-[90vh] max-w-5xl overflow-y-auto p-0">
      <div class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-base-300 bg-base-100 px-5 py-4">
        <div>
          <h2 class="text-xl font-semibold">{{ tr("Elasticsearch 备份管理与恢复模式操作文档") }}</h2>
          <p class="mt-1 text-sm text-base-content/60">{{ tr("涵盖快照仓库准备、业务索引范围、五种恢复模式入口、在线恢复方式、恢复状态明细、慢请求策略与排障。") }}</p>
        </div>
        <form method="dialog"><button class="btn btn-ghost btn-sm" :aria-label="tr(&quot;关闭操作文档&quot;)">{{ tr("关闭") }}</button></form>
      </div>

      <div class="space-y-4 p-5">
        <div role="alert" class="alert alert-warning">
          <div>
            <div class="font-medium">{{ tr("关键安全与一致性原则") }}</div>
            <div class="text-sm opacity-80">
              {{ tr("1. 本系统严格禁止通过 Web 删除任何 Elasticsearch 快照、仓库或 SLM 策略；历史快照的过期清理应通过受控的 SLM 策略保留规则（retention）执行。2. Elasticsearch 快照必须与 PostgreSQL (pgBackRest) 备份配对演练与恢复，避免上传回执与索引事实不一致。") }}
            </div>
          </div>
        </div>

        <details class="collapse collapse-arrow rounded-lg bg-base-200/40" open>
          <summary class="collapse-title font-semibold">{{ tr("1. 快照仓库前置准备（FS / Docker / S3）") }}</summary>
          <div class="collapse-content space-y-3 text-sm text-base-content/75">
            <p>{{ tr("Elasticsearch 不会在 Web 页面内自动创建仓库或修改集群配置。首次使用前需在 ES 节点完成仓库挂载与注册：") }}</p>
            <ol class="list-decimal space-y-2 pl-5">
              <li>{{ tr("共享文件系统仓库：在所有 master/data 节点的 elasticsearch.yml 中配置 path.repo（Docker 部署需挂载同一宿主机目录或共享存储到容器内相同路径，并确保 UID 1000 可写）。") }}</li>
              <li>{{ tr("对象存储仓库（推荐生产使用）：安装/启用 repository-s3（ES 8/9 内置），并将凭据写入 elasticsearch-keystore，切勿明文写入配置或仓库元数据。") }}</li>
              <li>{{ tr("注册仓库并执行 _verify 校验各节点连通性。") }}</li>
            </ol>
            <pre class="overflow-x-auto rounded-box bg-neutral p-3 text-xs text-neutral-content"><code># 示例 A：注册共享文件系统仓库（需先在 elasticsearch.yml 配置 path.repo: ["/mnt/es-backups"]）
curl -X PUT "{{ summary.elasticsearch?.url || 'https://127.0.0.1:9200' }}/_snapshot/nm_backup_repo" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "fs",
    "settings": {
      "location": "/mnt/es-backups/network-mapping",
      "compress": true
    }
  }'

# 示例 B：校验所有节点均可读写仓库
curl -X POST "{{ summary.elasticsearch?.url || 'https://127.0.0.1:9200' }}/_snapshot/nm_backup_repo/_verify?pretty"</code></pre>
            <p>{{ tr("如果服务端使用最小权限 API Key 连接 Elasticsearch，请为该角色授予目标仓库的 monitor_snapshot 与 create_snapshot 集群权限，无需授予 delete_snapshot 权限。") }}</p>
          </div>
        </details>

        <details class="collapse collapse-arrow rounded-lg bg-base-200/40">
          <summary class="collapse-title font-semibold">{{ tr("2. 系统业务索引范围与定时策略 (SLM)") }}</summary>
          <div class="collapse-content space-y-3 text-sm text-base-content/75">
            <p>{{ tr("点击「立即创建快照」时可自由选择目标仓库，以及「仅系统业务索引」「集群全部索引」或「手动勾选集群索引 / 数据流」三种备份范围。选择「仅系统业务索引」时会自动包含当前配置的全部业务索引与数据流：") }}</p>
            <ul class="list-disc space-y-1 pl-5 font-mono text-xs">
              <li v-for="pattern in summary.elasticsearch?.managedIndices || []" :key="pattern">{{ pattern }}</li>
            </ul>
            <p>{{ tr("可直接在「定时策略 (SLM)」标签页中新建、编辑或立即执行 SLM 定时快照策略、启停 SLM 服务并按策略触发保留期清理（禁止通过页面删除策略）。如需通过 API 配置，参考示例：") }}</p>
            <pre class="overflow-x-auto rounded-box bg-neutral p-3 text-xs text-neutral-content"><code>curl -X PUT "{{ summary.elasticsearch?.url || 'https://127.0.0.1:9200' }}/_slm/policy/nm-daily-snapshots" \
  -H "Content-Type: application/json" \
  -d '{
    "schedule": "0 30 2 * * ?",
    "name": "&lt;nm-daily-{now/d}&gt;",
    "repository": "nm_backup_repo",
    "config": {
      "indices": ["{{ (summary.elasticsearch?.managedIndices || ['network-mapping-*']).join('","') }}"],
      "ignore_unavailable": true,
      "include_global_state": false
    },
    "retention": {
      "expire_after": "30d",
      "min_count": 7,
      "max_count": 60
    }
  }'</code></pre>
            <p>{{ tr("创建快照后，请打开「查看明细」核对「系统业务索引覆盖核对」表格，确认状态为 SUCCESS 且失败分片为 0。") }}</p>
          </div>
        </details>

        <details class="collapse collapse-arrow rounded-lg bg-base-200/40" open>
          <summary class="collapse-title font-semibold">{{ tr("3. 五种进入与退出「Elasticsearch 备份恢复模式」的方式") }}</summary>
          <div class="collapse-content space-y-3 text-sm text-base-content/75">
            <p>{{ tr("进入 ES 备份恢复模式后，服务会从客户端底层、HTTP 中间件和全部后台工作线程彻底阻断所有 Elasticsearch 业务请求（返回 HTTP 503 与 code=elasticsearch_restore_mode），仅开放管理员受控的快照查看、在线恢复与恢复状态明细查询。") }}</p>
            <div class="overflow-x-auto">
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>{{ tr("方式") }}</th>
                    <th>{{ tr("进入方法") }}</th>
                    <th>{{ tr("退出方法") }}</th>
                    <th>{{ tr("适用场景") }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td class="font-medium">{{ tr("Web 管理") }}</td>
                    <td>{{ tr("在本页填写说明并点击「进入备份恢复模式」") }}</td>
                    <td>{{ tr("在本页点击「退出备份恢复模式」") }}</td>
                    <td>{{ tr("在线快速切换，实时生效") }}</td>
                  </tr>
                  <tr>
                    <td class="font-medium">{{ tr("CLI 管理") }}</td>
                    <td><code>es-backup restore-mode enter --reason "..."</code></td>
                    <td><code>es-backup restore-mode exit --yes</code></td>
                    <td>{{ tr("自动化脚本、SSH 运维、Docker exec 切换") }}</td>
                  </tr>
                  <tr>
                    <td class="font-medium">{{ tr("CLI 启动参数") }}</td>
                    <td><code>--elasticsearch-restore-mode</code></td>
                    <td>{{ tr("移除参数并重启服务") }}</td>
                    <td>{{ tr("ES 已停机或空集群时启动服务") }}</td>
                  </tr>
                  <tr>
                    <td class="font-medium">{{ tr("配置文件") }}</td>
                    <td><code>[elasticsearch] restore_mode = true</code></td>
                    <td>{{ tr("改为 false 并重启服务") }}</td>
                    <td>{{ tr("原生部署持久化配置锁定") }}</td>
                  </tr>
                  <tr>
                    <td class="font-medium">{{ tr("Docker 环境变量") }}</td>
                    <td><code>NM__ELASTICSEARCH__RESTORE_MODE=true</code></td>
                    <td>{{ tr("改为 false 并重建容器") }}</td>
                    <td>{{ tr("Docker Compose / 容器编排锁定") }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <pre class="overflow-x-auto rounded-box bg-neutral p-3 text-xs text-neutral-content"><code># 1) CLI 管理（原生部署，不连接 ES，仅需 PostgreSQL）
cyberspace-mapping-server --config ./config.toml es-backup restore-mode status
cyberspace-mapping-server --config ./config.toml es-backup restore-mode enter --reason "执行 ES 快照恢复"
cyberspace-mapping-server --config ./config.toml es-backup restore-mode exit --yes
cyberspace-mapping-server --config ./config.toml es-backup restore-mode history

# 2) CLI 管理（Docker 部署）
docker compose exec server /opt/cyberspace-mapping/bin/cyberspace-mapping-server \
  --config-source env es-backup restore-mode enter --reason "Docker ES 恢复"
docker compose exec server /opt/cyberspace-mapping/bin/cyberspace-mapping-server \
  --config-source env es-backup restore-mode exit --yes

# 3) CLI 启动参数（启动时跳过 ES 索引校验，零 ES 流量）
cyberspace-mapping-server --config ./config.toml --elasticsearch-restore-mode

# 4) 配置文件 config.toml
[elasticsearch]
restore_mode = true

# 5) Docker 环境变量（docker/.env 或 compose.yml）
NM__ELASTICSEARCH__RESTORE_MODE=true</code></pre>
            <p class="text-xs text-base-content/65">{{ tr("提示：通过 CLI 启动参数、config.toml 或 Docker 环境变量开启属于「启动锁定」，重启后仍会保持恢复模式；必须移除对应参数或改回 false 并重启服务，才能彻底恢复 ES 访问。") }}</p>
          </div>
        </details>

        <details class="collapse collapse-arrow rounded-lg bg-base-200/40" open>
          <summary class="collapse-title font-semibold">{{ tr("4. 在线恢复模式与恢复状态明细") }}</summary>
          <div class="collapse-content space-y-3 text-sm text-base-content/75">
            <p>{{ tr("在线恢复必须先进入「Elasticsearch 备份恢复模式」，且系统仅允许以下两种安全恢复方式（不支持直接删除线上索引）：") }}</p>
            <ul class="list-disc space-y-2 pl-5">
              <li><strong>{{ tr("关闭索引后恢复（close_and_restore）：") }}</strong>{{ tr("系统自动检测并关闭当前已打开的同名常规目标索引，再触发快照原位恢复。数据流底层 .ds-* 索引不支持 _close，将在「系统业务常规索引」模式下自动跳过。") }}</li>
              <li><strong>{{ tr("重命名恢复（rename_restore）：") }}</strong>{{ tr("不关闭也不覆盖任何现有索引，按指定前缀或正则表达式重命名为全新索引（如 restored-20261224-$1），提交前自动校验重命名目标无冲突，适合数据核对或恢复 .ds-* 数据流底层索引。") }}</li>
            </ul>
            <ol class="list-decimal space-y-2 pl-5">
              <li>{{ tr("（推荐）先在「设置 → 系统维护」进入系统维护模式，使扫描器在本地缓存结果。") }}</li>
              <li>{{ tr("进入「Elasticsearch 备份恢复模式」，确认顶部红色横幅出现。") }}</li>
              <li>{{ tr("在快照列表中点击目标快照的「在线恢复」，选择「关闭索引后恢复」或「重命名恢复」并提交。") }}</li>
              <li>{{ tr("提交后会自动打开「恢复状态明细」弹窗（也可随时点击页面右上角「恢复状态明细」或操作记录中的「恢复状态」），实时跟踪每个索引与分片的阶段（INDEX / VERIFY_INDEX / TRANSLOG / FINALIZE / DONE）、字节与文件进度。") }}</li>
              <li>{{ tr("确认所有目标分片达到 DONE 且集群健康正常后，退出「Elasticsearch 备份恢复模式」并由系统完成索引一致性校验。") }}</li>
            </ol>
          </div>
        </details>

        <details class="collapse collapse-arrow rounded-lg bg-base-200/40">
          <summary class="collapse-title font-semibold">{{ tr("5. 慢请求检测策略与常见问题排障") }}</summary>
          <div class="collapse-content space-y-2 text-sm text-base-content/75">
            <p><strong>{{ tr("慢请求检测默认排除：") }}</strong>{{ tr("由于 ES 快照仓库（特别是 S3 等对象存储）接口耗时天然高于常规 API，所有 /api/admin/backups/elasticsearch/* 路径默认排除在慢请求告警之外。如需对特定 ES 备份路径开启慢请求监控，请前往「设置 → 运行策略 → 健康监控 → 操作覆盖规则」找到对应 ES 备份操作并点击「手动开启」。") }}</p>
            <p><strong>{{ tr("未检测到快照仓库：") }}</strong>{{ tr("表示 Elasticsearch 尚未注册任何 _snapshot 仓库，请先按第 1 节在 ES 节点注册仓库并执行校验。") }}</p>
            <p><strong>{{ tr("快照状态为 PARTIAL：") }}</strong>{{ tr("表示部分主分片在快照期间不可用或失败。点击「查看明细」检查 failures 字段与分片健康，切勿将该快照视为完整可恢复基线。") }}</p>
            <p><strong>{{ tr("退出恢复模式后提示索引校验失败：") }}</strong>{{ tr("通常是因为恢复的快照缺少 PostgreSQL 回执中引用的某个月份观察索引或投影索引，或 ES 分片仍在初始化。请检查 ES 索引列表与 PG 配对备份边界。") }}</p>
            <p><strong>{{ tr("恢复模式期间 /healthz 返回 503：") }}</strong>{{ tr("属于预期行为：恢复模式期间禁止探活 ES，因此就绪探针报告 ES 不可用；管理后台与 PG 功能仍可正常访问。") }}</p>
            <p><strong>{{ tr("为什么页面没有删除快照按钮？") }}</strong>{{ tr("为防止误删或越权破坏灾备基线，系统前后端均不提供任何删除快照或删除仓库的接口；历史快照清理请通过 ES SLM 策略受控执行。") }}</p>
          </div>
        </details>
      </div>
    </div>
    <form method="dialog" class="modal-backdrop"><button>{{ tr("关闭操作文档") }}</button></form>
  </dialog>
</template>
