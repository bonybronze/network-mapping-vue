import { onBeforeUnmount, watch, toValue } from 'vue'
import { observeResource } from '../utils/resourceEvents.js'

/** Observe a resource while the component is mounted. A null URL suspends it. */
export function useResourceEvents(url, refresh, options) {
  let stop
  const unwatch = watch(() => toValue(url), path => {
    stop?.()
    stop = path ? observeResource(path, refresh, options) : null
  }, { immediate: true })
  onBeforeUnmount(() => { unwatch(); stop?.() })
}
