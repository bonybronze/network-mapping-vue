import { tr } from '../i18n/index.js'
import { scanProfileLabel } from './scanProfiles.js'
import { routingLocation, routingSummary } from './scanRouting.js'

const STAGE_LABELS = {
  port_discovery: () => tr('端口发现'),
  service_detection: () => tr('服务识别'),
  vulnerability_detection: () => tr('漏洞检测'),
  dns_lookup: () => tr('DNS 查询'),
  domain_probe: () => tr('域名直连探测')
}

const DISPATCH_LABELS = {
  automatic: () => tr('自动分配'),
  selected: () => tr('指定扫描器'),
  all: () => tr('全部扫描器')
}

export function formatShortDuration(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return ''
  const diff = endMs - startMs
  if (diff < 1000) return `${diff} ms`
  if (diff < 10000) {
    const tenths = Math.round(diff / 100) / 10
    if (tenths < 10) return tr('{0} 秒', [tenths.toFixed(1)])
  }
  const roundedSecs = Math.round(diff / 1000)
  if (roundedSecs < 60) return tr('{0} 秒', [roundedSecs])
  const mins = Math.floor(roundedSecs / 60)
  const secs = roundedSecs % 60
  if (mins < 60) return secs > 0 ? tr('{0} 分 {1} 秒', [mins, secs]) : tr('{0} 分', [mins])
  const hours = Math.floor(mins / 60)
  const remMins = mins % 60
  return remMins > 0 ? tr('{0} 小时 {1} 分', [hours, remMins]) : tr('{0} 小时', [hours])
}

function plannedStagesText(scanPlan) {
  const stages = Array.isArray(scanPlan?.stages) ? scanPlan.stages : []
  if (!stages.length) return ''
  const labels = stages
    .map(stage => STAGE_LABELS[stage?.type]?.() || stage?.type)
    .filter(Boolean)
  if (scanPlan?.udp_inventory) labels.push(tr('UDP 服务发现'))
  return labels.join(' → ')
}

export function buildTaskTimeline(task, currentExecution, options = {}) {
  if (!task) return []
  const {
    formatTime = (v) => (v ? String(v) : '-'),
    canReadWeb = true,
    nowMs = Date.now()
  } = options

  const steps = []
  const exec = currentExecution || {}
  const status = exec.status || task.task_status || 'pending'
  const isDnsTask = task.task_kind === 'dns'
  const tl = task.execution_timeline || {}

  // 1. Task created
  const dispatchLabel = DISPATCH_LABELS[task.dispatch_mode]?.() || task.dispatch_mode || ''
  const modeLabel = scanProfileLabel(task.scan_profile, { isDnsTask, scanPlan: task.scan_plan })
  const targetCount = Array.isArray(task.task_target) ? task.task_target.length : 0
  const createDetails = []
  if (task.task_initiator) createDetails.push(tr('发起人：{0}', [task.task_initiator]))
  if (modeLabel) createDetails.push(modeLabel)
  if (dispatchLabel) createDetails.push(dispatchLabel)
  if (targetCount > 0) createDetails.push(tr('{0} 个目标', [targetCount]))
  if (task.retry_of_task_id) createDetails.push(tr('重试自历史任务'))
  steps.push({
    key: 'created',
    time: formatTime(task.task_create_time),
    label: tr('创建扫描任务'),
    detail: createDetails.join(' · '),
    badge: '',
    state: 'done'
  })

  // 2. Smart routing decision
  const routingDecision = exec.routing_decision || task.routing
  if (routingDecision && (tl.routing_updated_at || routingDecision.preferred_scanner_id || routingDecision.assigned_scanner_id || routingDecision.reason)) {
    const geo = routingLocation(routingDecision.target_geo)
    const summary = routingSummary(routingDecision)
    steps.push({
      key: 'routing',
      time: tl.routing_updated_at ? formatTime(tl.routing_updated_at) : formatTime(task.task_create_time),
      label: tr('扫描器路由分配'),
      detail: geo && geo !== '-' ? `${summary} · ${tr('目标地域：')}${geo}` : summary,
      badge: '',
      state: 'done'
    })
  }

  // 3. Maintenance hold if active
  if (tl.maintenance_hold) {
    steps.push({
      key: 'maintenance_hold',
      time: tl.maintenance_hold_until ? formatTime(tl.maintenance_hold_until) : tr('暂停中'),
      label: tr('系统维护暂停'),
      detail: tl.maintenance_hold_until
        ? tr('等待维护窗口结束后恢复执行（预计 {0}）', [formatTime(tl.maintenance_hold_until)])
        : tr('节点处于维护暂停状态，等待恢复执行'),
      badge: tr('暂停'),
      state: 'warning'
    })
  }

  // 4. Waiting in queue OR scanner started execution
  const startTime = exec.task_start_time ?? task.task_start_time
  const endTime = exec.task_end_time ?? task.task_end_time
  const scannerName = exec.scanner_name || task.scanner_name || exec.scanner_id || task.scanner_id || ''
  const attempts = exec.attempt_count ?? task.attempt_count ?? 0

  if (!startTime) {
    if (status === 'cancelled') {
      steps.push({
        key: 'cancelled_before_start',
        time: endTime ? formatTime(endTime) : '-',
        label: tr('排队期间已取消'),
        detail: tr('任务在扫描器领取前被取消'),
        badge: tr('已取消'),
        state: 'warning'
      })
      return steps
    }
    if (status === 'failed') {
      steps.push({
        key: 'failed_before_start',
        time: endTime ? formatTime(endTime) : '-',
        label: tr('排队期间失败'),
        detail: exec.failure_reason || task.failure_reason || tr('任务在扫描器领取前失败'),
        badge: tr('失败'),
        state: 'error'
      })
      return steps
    }
    const waitDuration = formatShortDuration(task.task_create_time, nowMs)
    steps.push({
      key: 'queued',
      time: tr('等待领取'),
      label: tr('排队等待扫描器领取'),
      detail: scannerName
        ? tr('指定扫描器：{0}', [scannerName])
        : tr('等待满足能力的在线扫描器自动领取'),
      badge: waitDuration ? tr('已等待 {0}', [waitDuration]) : '',
      state: 'active'
    })
    return steps
  }

  const queueDuration = formatShortDuration(task.task_create_time, startTime)
  const stagesText = plannedStagesText(task.scan_plan)
  const startDetails = []
  if (scannerName) startDetails.push(tr('扫描器：{0}', [scannerName]))
  if (exec.scanner_location) startDetails.push(exec.scanner_location)
  if (stagesText) startDetails.push(tr('阶段：{0}', [stagesText]))
  steps.push({
    key: 'started',
    time: formatTime(startTime),
    label: tr('扫描器开始执行'),
    detail: startDetails.join(' · '),
    badge: attempts > 1
      ? tr('第 {0} 次尝试', [attempts])
      : (queueDuration ? tr('排队 {0}', [queueDuration]) : ''),
    state: 'done'
  })

  // 5. Cancel requested while running
  if ((exec.cancel_requested || task.cancel_requested) && status === 'running') {
    steps.push({
      key: 'cancel_requested',
      time: tr('进行中'),
      label: tr('已请求取消任务'),
      detail: tr('已向扫描器下发取消指令，等待当前批次安全停止'),
      badge: tr('取消中'),
      state: 'warning'
    })
  }

  // 6. Result upload batches
  const upload = tl.upload
  if (upload && upload.batch_count > 0) {
    const proto = upload.protocol_version ? `v${upload.protocol_version}` : ''
    const summaryText = proto
      ? tr('共 {0} 批 · {1} 条观察记录（协议 {2}）', [upload.batch_count, upload.observation_count, proto])
      : tr('共 {0} 批 · {1} 条观察记录', [upload.batch_count, upload.observation_count])
    const failedNote = upload.failed_batches > 0
      ? ` · ${tr('{0} 批曾写入异常', [upload.failed_batches])}`
      : ''

    if (upload.batch_count === 1) {
      steps.push({
        key: 'upload_single',
        time: formatTime(upload.first_batch_at),
        label: upload.has_final_batch ? tr('完成结果上传') : tr('已接收首批结果'),
        detail: `${summaryText}${failedNote}`,
        badge: tr('{0} 批', [upload.batch_count]),
        state: upload.failed_batches > 0 ? 'warning' : (upload.has_final_batch ? 'done' : 'active')
      })
    } else {
      steps.push({
        key: 'upload_first',
        time: formatTime(upload.first_batch_at),
        label: tr('开始接收结果上传'),
        detail: tr('扫描器分批回传扫描观察结果'),
        badge: '',
        state: 'done'
      })
      const uploadSpan = formatShortDuration(upload.first_batch_at, upload.last_batch_at)
      steps.push({
        key: 'upload_last',
        time: formatTime(upload.last_batch_at),
        label: upload.has_final_batch ? tr('完成全部分批上传') : tr('持续接收结果批次'),
        detail: `${summaryText}${uploadSpan ? ` · ${tr('上传耗时 {0}', [uploadSpan])}` : ''}${failedNote}`,
        badge: tr('{0} 批', [upload.batch_count]),
        state: upload.failed_batches > 0 ? 'warning' : (upload.has_final_batch ? 'done' : 'active')
      })
    }
  }

  // 7. Execution completion / live running state
  if (endTime) {
    const execDuration = formatShortDuration(startTime, endTime)
    if (status === 'failed') {
      steps.push({
        key: 'ended',
        time: formatTime(endTime),
        label: tr('扫描执行失败'),
        detail: exec.failure_reason || task.failure_reason || tr('未知原因'),
        badge: execDuration ? tr('耗时 {0}', [execDuration]) : tr('失败'),
        state: 'error'
      })
    } else if (status === 'cancelled') {
      steps.push({
        key: 'ended',
        time: formatTime(endTime),
        label: tr('扫描已取消'),
        detail: tr('任务执行已终止'),
        badge: execDuration ? tr('耗时 {0}', [execDuration]) : tr('已取消'),
        state: 'warning'
      })
    } else {
      const s = exec.summary || task.summary || {}
      const parts = isDnsTask
        ? [tr('{0} 条 DNS 观察', [s.result_count ?? 0])]
        : [
            tr('{0} 个 IP', [s.ip_count ?? 0]),
            tr('{0} 个端口', [s.port_count ?? 0]),
            tr('{0} 条观察', [s.result_count ?? 0])
          ]
      if (!isDnsTask && (task.summary?.vulnerability_count ?? 0) > 0) {
        parts.push(tr('{0} 条漏洞', [task.summary.vulnerability_count]))
      }
      steps.push({
        key: 'ended',
        time: formatTime(endTime),
        label: status === 'partial' ? tr('扫描部分完成') : tr('扫描器执行完成'),
        detail: parts.join(' · '),
        badge: execDuration ? tr('耗时 {0}', [execDuration]) : '',
        state: status === 'partial' ? 'warning' : 'done'
      })
    }
  } else if (status === 'running') {
    const runningElapsed = formatShortDuration(startTime, nowMs)
    const leaseText = (exec.lease_expires_at || task.lease_expires_at)
      ? tr('租约有效至 {0}', [formatTime(exec.lease_expires_at || task.lease_expires_at)])
      : tr('扫描器正在执行探测并持续上报心跳')
    steps.push({
      key: 'running',
      time: tr('执行中'),
      label: tr('扫描器正在执行'),
      detail: leaseText,
      badge: runningElapsed ? tr('已运行 {0}', [runningElapsed]) : tr('运行中'),
      state: 'active'
    })
  }

  // 8. Asset projection outbox (non-DNS tasks)
  const projStatus = exec.projection_status || task.projection_status
  const proj = tl.projection
  if (!isDnsTask && projStatus && !['not_applicable', 'not_started'].includes(projStatus)) {
    const phaseText = proj?.phase === 'refreshing' ? tr('索引刷新') : tr('资产写入')
    if (projStatus === 'ready') {
      const projDuration = formatShortDuration(proj?.created_at, proj?.processed_at)
      steps.push({
        key: 'projection',
        time: proj?.processed_at ? formatTime(proj.processed_at) : formatTime(endTime),
        label: tr('当前资产视图发布完成'),
        detail: proj?.processed_endpoints != null
          ? tr('已同步 {0} 个端点至当前资产与搜索视图', [proj.processed_endpoints])
          : tr('扫描结果已发布至当前资产与搜索视图'),
        badge: projDuration ? tr('耗时 {0}', [projDuration]) : tr('已完成'),
        state: 'done'
      })
    } else if (projStatus === 'retrying') {
      steps.push({
        key: 'projection',
        time: proj?.updated_at ? formatTime(proj.updated_at) : tr('重试中'),
        label: tr('当前资产视图发布重试中'),
        detail: proj?.last_error
          ? tr('阶段：{0} · 第 {1} 次重试 · {2}', [phaseText, proj.attempts || 1, proj.last_error])
          : tr('阶段：{0} · 等待后台任务重试', [phaseText]),
        badge: tr('重试中'),
        state: 'warning'
      })
    } else {
      steps.push({
        key: 'projection',
        time: proj?.updated_at ? formatTime(proj.updated_at) : tr('处理中'),
        label: tr('正在发布当前资产视图'),
        detail: proj?.processed_endpoints
          ? tr('阶段：{0} · 已处理 {1} 个端点', [phaseText, proj.processed_endpoints])
          : tr('阶段：{0} · 后台异步写入中', [phaseText]),
        badge: tr('处理中'),
        state: 'active'
      })
    }
  }

  // 9. Async server-side OS detection derivation
  if (!isDnsTask && tl.os_detection) {
    const os = tl.os_detection
    if (os.processed_at) {
      steps.push({
        key: 'os_detection',
        time: formatTime(os.processed_at),
        label: tr('操作系统派生识别完成'),
        detail: tr('服务端已基于服务指纹完成 OS 派生分析'),
        badge: '',
        state: 'done'
      })
    } else {
      steps.push({
        key: 'os_detection',
        time: os.updated_at ? formatTime(os.updated_at) : tr('队列中'),
        label: os.last_error ? tr('操作系统派生识别重试中') : tr('操作系统派生识别处理中'),
        detail: os.last_error || tr('服务端后台异步分析服务指纹中'),
        badge: os.last_error ? tr('重试中') : tr('异步'),
        state: os.last_error ? 'warning' : 'active'
      })
    }
  }

  // 10. Async server-side Web technology derivation
  if (!isDnsTask && canReadWeb && tl.web_detection) {
    const web = tl.web_detection
    if (web.processed_at) {
      steps.push({
        key: 'web_detection',
        time: formatTime(web.processed_at),
        label: tr('Web 技术栈派生识别完成'),
        detail: tr('服务端已基于 HTTP/HTTPS 证据完成技术栈匹配'),
        badge: '',
        state: 'done'
      })
    } else {
      steps.push({
        key: 'web_detection',
        time: web.updated_at ? formatTime(web.updated_at) : tr('队列中'),
        label: web.last_error ? tr('Web 技术栈派生识别重试中') : tr('Web 技术栈派生识别处理中'),
        detail: web.last_error || tr('服务端后台异步匹配 Web 技术栈规则中'),
        badge: web.last_error ? tr('重试中') : tr('异步'),
        state: web.last_error ? 'warning' : 'active'
      })
    }
  }

  // 11. DNS follow-up subtask note
  const followUp = task.generation_metadata?.dns_follow_up
  if (isDnsTask && followUp?.enabled && followUp?.scan_profile) {
    const followLabel = scanProfileLabel(followUp.scan_profile)
    steps.push({
      key: 'dns_follow_up',
      time: endTime ? formatTime(endTime) : tr('待触发'),
      label: tr('域名解析后续扫描联动'),
      detail: endTime
        ? tr('已按授权网段筛选解析 IP 并调度后续任务（{0}）', [followLabel])
        : tr('解析完成后将按授权网段自动生成后续任务（{0}）', [followLabel]),
      badge: followLabel,
      state: endTime && status === 'succeeded' ? 'done' : 'pending'
    })
  }

  const domainProbe = task.generation_metadata?.domain_probe
  if (isDnsTask && domainProbe?.enabled) {
    const probeLabel = scanProfileLabel('domain_probe')
    steps.push({
      key: 'domain_probe_follow_up',
      time: endTime ? formatTime(endTime) : tr('待触发'),
      label: tr('域名直连探测联动'),
      detail: endTime
        ? tr('已按解析结果调度域名直连探测子任务（SNI + Host）')
        : tr('解析完成后将自动生成域名直连探测子任务（SNI + Host）'),
      badge: probeLabel,
      state: endTime && status === 'succeeded' ? 'done' : 'pending'
    })
  }

  return steps
}
