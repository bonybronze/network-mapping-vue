export const RESULT_VIEWS = ['ip', 'domain_endpoint']

export function normalizeResultView(value) {
  return RESULT_VIEWS.includes(value) ? value : null
}

export function otherResultView(view) {
  return view === 'ip' ? 'domain_endpoint' : 'ip'
}

// Picks the tab to show once both views of a new search have settled.
export function preferredResultView(current, states, touched) {
  if (touched) return current
  const other = otherResultView(current)
  const active = states[current]
  const alternative = states[other]
  const activeEmpty = Boolean(active?.error) || active?.result?.total === 0
  return activeEmpty && alternative?.result?.total > 0 ? other : current
}
