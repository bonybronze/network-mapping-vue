export function shouldTriggerDetailGeneration(search = '') {
  const value = new URLSearchParams(search).get('generate')?.trim().toLowerCase()
  return !['0', 'false', 'no', 'off'].includes(value || '')
}

export function formatDetailAutoGeneration(autoGen, { hasData = false, tr, formatTime } = {}) {
  if (!autoGen || typeof autoGen !== 'object' || !autoGen.status) return null
  const translate = typeof tr === 'function' ? tr : (text) => text
  const taskId = autoGen.task_id || ''

  if (hasData) {
    if (autoGen.status === 'created') {
      return {
        tone: 'info',
        message: translate('已创建目标更新任务，扫描完成后可刷新查看。'),
        taskId,
        showRefresh: true,
        suppressesError: false,
      }
    }
    if (autoGen.status === 'existing') {
      return {
        tone: 'info',
        message: translate('该目标已有任务正在排队或执行。'),
        taskId,
        showRefresh: true,
        suppressesError: false,
      }
    }
    return null
  }

  switch (autoGen.status) {
    case 'created':
      return {
        tone: 'info',
        message: translate('暂无扫描记录，已自动创建扫描任务并在后台执行中。'),
        taskId,
        showRefresh: true,
        suppressesError: true,
      }
    case 'existing':
      return {
        tone: 'info',
        message: translate('暂无扫描记录，该目标已有扫描任务正在排队或执行中。'),
        taskId,
        showRefresh: true,
        suppressesError: true,
      }
    case 'cooldown': {
      const until = autoGen.next_eligible_at && typeof formatTime === 'function'
        ? `${translate('冷却至')} ${formatTime(autoGen.next_eligible_at)}`
        : ''
      const base = translate('暂无扫描记录，该目标处于自动更新冷却期内。')
      return {
        tone: 'warning',
        message: until ? `${base} ${until}` : base,
        taskId,
        showRefresh: true,
        suppressesError: true,
      }
    }
    case 'queue_full':
      return {
        tone: 'warning',
        message: translate('搜索更新队列已满，请稍后重新搜索。'),
        taskId,
        showRefresh: true,
        suppressesError: false,
      }
    case 'rate_limited':
      return {
        tone: 'warning',
        message: translate('本小时搜索生成任务已达上限。'),
        taskId,
        showRefresh: false,
        suppressesError: false,
      }
    case 'out_of_scope':
      return {
        tone: 'warning',
        message: translate('该目标不在已启用的搜索扫描范围内。'),
        taskId,
        showRefresh: false,
        suppressesError: false,
      }
    case 'unavailable':
      return {
        tone: 'warning',
        message: translate('自动更新暂不可用，请稍后重试。'),
        taskId,
        showRefresh: true,
        suppressesError: false,
      }
    default:
      return null
  }
}
