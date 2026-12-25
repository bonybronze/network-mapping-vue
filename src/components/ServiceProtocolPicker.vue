<script setup>
import { computed, ref } from 'vue'
import { tr } from '../i18n/index.js'
import { serviceCategoryLabel } from '@/utils/scanProfiles'
import { serviceCategoryOrder } from '@/utils/serviceDetection'

const props = defineProps({
  items: { type: Array, required: true },
  modelValue: { type: Array, required: true },
  defaultValues: { type: Array, default: null },
  showPort: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  hint: { type: String, default: '' }
})

const emit = defineEmits(['update:modelValue'])

const keyword = ref('')

const selectedSet = computed(() => new Set(props.modelValue))

const filteredGroups = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  const matched = props.items.filter(item => {
    if (!q) return true
    return item.label.toLowerCase().includes(q)
      || item.value.toLowerCase().includes(q)
      || (item.port && String(item.port).includes(q))
  })
  const byCategory = new Map()
  for (const item of matched) {
    const key = item.category || 'network'
    if (!byCategory.has(key)) byCategory.set(key, [])
    byCategory.get(key).push(item)
  }
  const ordered = []
  for (const cat of serviceCategoryOrder) {
    if (byCategory.has(cat)) {
      ordered.push({ key: cat, label: serviceCategoryLabel(cat), items: byCategory.get(cat) })
      byCategory.delete(cat)
    }
  }
  for (const [key, list] of byCategory.entries()) {
    ordered.push({ key, label: serviceCategoryLabel(key), items: list })
  }
  return ordered
})

function toggle(value) {
  if (props.disabled) return
  const next = new Set(props.modelValue)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  const ordered = props.items.map(i => i.value).filter(v => next.has(v))
  emit('update:modelValue', ordered)
}

function selectAll() {
  if (props.disabled) return
  emit('update:modelValue', props.items.map(i => i.value))
}

function clearAll() {
  if (props.disabled) return
  emit('update:modelValue', [])
}

function resetDefault() {
  if (props.disabled) return
  const defaults = props.defaultValues ?? props.items.map(i => i.value)
  emit('update:modelValue', [...defaults])
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <input
        v-model="keyword"
        type="search"
        class="input input-sm w-full sm:w-56"
        :placeholder="tr('搜索协议名称或端口...')"
        :disabled="disabled"
      />
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="badge badge-ghost badge-sm">
          {{ tr('已选 {0}/{1}', [modelValue.length, items.length]) }}
        </span>
        <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled" @click="selectAll">
          {{ tr('全选') }}
        </button>
        <button type="button" class="btn btn-ghost btn-xs" :disabled="disabled" @click="clearAll">
          {{ tr('清空') }}
        </button>
        <button
          v-if="defaultValues"
          type="button"
          class="btn btn-ghost btn-xs"
          :disabled="disabled"
          @click="resetDefault"
        >
          {{ tr('恢复默认') }}
        </button>
      </div>
    </div>

    <div v-if="filteredGroups.length === 0" class="py-3 text-center text-xs opacity-60">
      {{ tr('没有匹配的协议') }}
    </div>

    <div v-else class="space-y-2.5">
      <div v-for="group in filteredGroups" :key="group.key" class="rounded-lg border border-base-300/70 bg-base-200/30 p-2.5">
        <div class="mb-1.5 text-xs font-medium opacity-70">{{ group.label }}</div>
        <div class="flex flex-wrap gap-x-4 gap-y-1.5">
          <label
            v-for="item in group.items"
            :key="item.value"
            class="label cursor-pointer justify-start gap-1.5 py-0.5"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-xs"
              :checked="selectedSet.has(item.value)"
              :disabled="disabled"
              @change="toggle(item.value)"
            />
            <span class="text-xs">
              {{ item.label }}<template v-if="showPort && item.port"> · {{ item.port }}</template>
            </span>
            <span v-if="item.optIn" class="badge badge-outline badge-xs opacity-70">{{ tr('按需') }}</span>
          </label>
        </div>
      </div>
    </div>

    <p v-if="hint" class="text-xs opacity-60">{{ hint }}</p>
  </div>
</template>
