const cleanups = new WeakMap()

export function statusPopoverOffset(anchorLeft, panelWidth, viewportWidth, gutter) {
  const rightmost = Math.max(gutter, viewportWidth - gutter - panelWidth)
  return Math.min(Math.max(anchorLeft, gutter), rightmost) - anchorLeft
}

export const vStatusPopover = {
  mounted(panel, { value: dismiss }) {
    const anchor = panel.parentElement
    if (!anchor) return

    function align() {
      const viewport = document.documentElement
      const gutter = Number.parseFloat(getComputedStyle(viewport).fontSize) || 16
      const viewportWidth = viewport.clientWidth
      const rect = anchor.getBoundingClientRect()
      panel.style.maxWidth = `${Math.max(0, viewportWidth - 2 * gutter)}px`
      panel.style.left = `${statusPopoverOffset(rect.left, panel.offsetWidth, viewportWidth, gutter)}px`

      const below = viewport.clientHeight - rect.bottom - gutter
      const above = rect.top - gutter
      const flip = panel.scrollHeight > below && above > below
      panel.style.top = flip ? 'auto' : '100%'
      panel.style.bottom = flip ? '100%' : 'auto'
      panel.style.maxHeight = `${Math.max(0, flip ? above : below)}px`
      panel.style.overflowY = 'auto'
    }

    align()
    window.addEventListener('resize', align)
    const onScroll = (event) => {
      if (!(event.target instanceof Node) || !panel.contains(event.target)) align()
    }
    const onPointerDown = (event) => {
      if (event.target instanceof Node && !anchor.contains(event.target)) dismiss()
    }
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    document.addEventListener('pointerdown', onPointerDown, true)
    cleanups.set(panel, () => {
      window.removeEventListener('resize', align)
      window.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    })
  },
  unmounted(panel) {
    cleanups.get(panel)?.()
    cleanups.delete(panel)
  },
}
