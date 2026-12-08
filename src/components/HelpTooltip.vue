<script setup>
import AutoTooltip from './AutoTooltip.vue'

defineProps({ content: { type: String, required: true } })
</script>

<template>
  <AutoTooltip :content="content" :copyable="false">
    <span tabindex="0" class="cursor-help rounded-sm border-b border-dotted border-base-content/40 outline-offset-4"><slot /></span>
  </AutoTooltip>
</template>
