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
  const activeTotal = active?.total ?? active?.result?.total
  const alternativeTotal = alternative?.total ?? alternative?.result?.total
  const activeEmpty = Boolean(active?.error) || activeTotal === 0
  return activeEmpty && alternativeTotal > 0 ? other : current
}
