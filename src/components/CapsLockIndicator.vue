<script setup>
import { SquareLetterA } from '@lucide/vue'
import { tr } from '@/i18n'

defineProps({
  visible: { type: Boolean, default: false },
})
</script>

<template>
  <Transition
    enter-active-class="transition duration-150 ease-out motion-reduce:transition-none"
    enter-from-class="opacity-0 scale-90"
    enter-to-class="opacity-100 scale-100"
    leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
    leave-from-class="opacity-100 scale-100"
    leave-to-class="opacity-0 scale-90"
  >
    <span
      v-if="visible"
      class="inline-flex shrink-0 items-center text-base-content/50"
      role="status"
      :title="tr('大写锁定已开启')"
      :aria-label="tr('大写锁定已开启')"
    >
      <SquareLetterA :size="20" :stroke-width="2.5" aria-hidden="true" />
    </span>
  </Transition>
</template>
