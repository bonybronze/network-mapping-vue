<script setup>
import { computed } from 'vue'
import countries from 'flag-icons/country.json'

const VALID_FLAG_CODES = new Set(
  Array.isArray(countries)
    ? countries.map((item) => String(item?.code || '').trim().toLowerCase()).filter(Boolean)
    : [],
)

const props = defineProps({
  code: {
    type: String,
    default: '',
  },
})

const flagCode = computed(() => {
  const normalized = String(props.code || '').trim().toLowerCase()
  return normalized && VALID_FLAG_CODES.has(normalized) ? normalized : ''
})
</script>

<template>
  <span
    v-if="flagCode"
    class="fi shrink-0 rounded-[2px]"
    :class="`fi-${flagCode}`"
    aria-hidden="true"
  ></span>
</template>
