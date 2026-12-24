<script setup>
import { computed, onMounted, ref, useId } from 'vue'
import { tr } from '../i18n/index.js'
import http from '../utils/http'
import AssetTags from './AssetTags.vue'
import ConfirmDialog from './ConfirmDialog.vue'

const props = defineProps({
  tags: {
    type: Array,
    default: () => [],
  },
  categories: {
    type: Array,
    default: () => [],
  },
})

const fieldId = useId()
const confirmDialog = ref(null)
const dialogRef = ref(null)
const rules = ref([])
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const successMessage = ref('')

const ruleForm = ref({
  id: null,
  name: '',
  description: '',
  enabled: true,
  priority: 100,
  match_kind: 'ip_cidr',
  match_values_text: '',
  tag_id: '',
  ttl_months: 6,
  skip_cdn: true,
})

const previewForm = ref({
  ip: '',
  asn: '',
  domains_text: '',
  is_cdn: false,
})
const previewLoading = ref(false)
const previewError = ref('')
const previewResult = ref(null)

const matchKindOptions = computed(() => [
  { value: 'ip_cidr', label: tr('IP / CIDR 段') },
  { value: 'asn_range', label: tr('ASN / ASN 段') },
  { value: 'domain_suffix', label: tr('域名后缀') },
])

function matchKindLabel(kind) {
  if (kind === 'ip_cidr') return tr('IP / CIDR 段')
  if (kind === 'asn_range') return tr('ASN / ASN 段')
  if (kind === 'domain_suffix') return tr('域名后缀')
  return kind
}

function matchPlaceholder(kind) {
  if (kind === 'ip_cidr') return tr("每行一项，支持 CIDR、单 IP 或 IP 区间，例如：\n10.20.0.0/16\n198.51.100.1-198.51.100.50\n2001:db8::/32")
  if (kind === 'asn_range') return tr("每行一项，支持单个 ASN 或区间，例如：\nAS4134\nAS400000-AS409999")
  return tr("每行一项，支持精确后缀、单标签通配符 *（不跨段，.gov.* 不匹配 .gov.example.cn）或 ??（两位国家顶级域），例如：\n.gov.*\n.edu.??\nexample.com")
}

function apiMessage(error, fallback) {
  return error.response?.data?.message || fallback
}

async function loadRules() {
  loading.value = true
  errorMessage.value = ''
  try {
    const response = await http.get('/api/tag-rules')
    rules.value = response.data?.data || []
  } catch (error) {
    errorMessage.value = apiMessage(error, tr('自动标签策略加载失败。'))
  } finally {
    loading.value = false
  }
}

function openRuleDialog(rule = null) {
  errorMessage.value = ''
  successMessage.value = ''
  ruleForm.value = rule
    ? {
        id: rule.id,
        name: rule.name,
        description: rule.description || '',
        enabled: Boolean(rule.enabled),
        priority: Number(rule.priority ?? 100),
        match_kind: rule.match_kind || 'ip_cidr',
        match_values_text: (rule.match_values || []).join('\n'),
        tag_id: rule.tag_id,
        ttl_months: Number(rule.ttl_months ?? 6),
        skip_cdn: Boolean(rule.options?.skip_cdn),
      }
    : {
        id: null,
        name: '',
        description: '',
        enabled: true,
        priority: 100,
        match_kind: 'ip_cidr',
        match_values_text: '',
        tag_id: props.tags[0]?.id || '',
        ttl_months: 6,
        skip_cdn: true,
      }
  dialogRef.value?.showModal()
}

async function saveRule() {
  const match_values = ruleForm.value.match_values_text
    .split(/[\r\n,，]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (!ruleForm.value.name.trim()) {
    errorMessage.value = tr('请输入策略名称。')
    return
  }
  if (!ruleForm.value.tag_id) {
    errorMessage.value = tr('请选择目标标签。')
    return
  }
  if (match_values.length === 0) {
    errorMessage.value = tr('请至少填写一项匹配规则。')
    return
  }
  const payload = {
    name: ruleForm.value.name.trim(),
    description: ruleForm.value.description.trim() || null,
    enabled: Boolean(ruleForm.value.enabled),
    priority: Number(ruleForm.value.priority) || 0,
    match_kind: ruleForm.value.match_kind,
    match_values,
    options: { skip_cdn: ruleForm.value.match_kind === 'domain_suffix' ? Boolean(ruleForm.value.skip_cdn) : false },
    tag_id: Number(ruleForm.value.tag_id),
    ttl_months: Number(ruleForm.value.ttl_months) || 0,
  }
  saving.value = true
  errorMessage.value = ''
  successMessage.value = ''
  try {
    if (ruleForm.value.id) {
      await http.patch(`/api/tag-rules/${ruleForm.value.id}`, payload)
      successMessage.value = tr('自动标签策略已更新。')
    } else {
      await http.post('/api/tag-rules', payload)
      successMessage.value = tr('自动标签策略已创建。')
    }
    dialogRef.value?.close()
    await loadRules()
  } catch (error) {
    errorMessage.value = apiMessage(error, tr('自动标签策略保存失败。'))
  } finally {
    saving.value = false
  }
}

async function toggleRule(rule) {
  saving.value = true
  errorMessage.value = ''
  successMessage.value = ''
  try {
    await http.patch(`/api/tag-rules/${rule.id}`, {
      name: rule.name,
      description: rule.description || null,
      enabled: !rule.enabled,
      priority: rule.priority,
      match_kind: rule.match_kind,
      match_values: rule.match_values || [],
      options: rule.options || {},
      tag_id: rule.tag_id,
      ttl_months: rule.ttl_months,
    })
    await loadRules()
  } catch (error) {
    errorMessage.value = apiMessage(error, tr('策略状态更新失败。'))
  } finally {
    saving.value = false
  }
}

async function deleteRule(rule) {
  const confirmed = await confirmDialog.value?.confirm({
    title: tr('删除自动标签策略'),
    message: tr('确定删除策略“{0}”吗？已自动打上的历史标签不会被移除。', [rule.name]),
    confirmText: tr('删除'),
    confirmClass: 'btn-error',
  })
  if (!confirmed) return
  saving.value = true
  errorMessage.value = ''
  successMessage.value = ''
  try {
    await http.delete(`/api/tag-rules/${rule.id}`)
    successMessage.value = tr('自动标签策略已删除。')
    await loadRules()
  } catch (error) {
    errorMessage.value = apiMessage(error, tr('自动标签策略删除失败。'))
  } finally {
    saving.value = false
  }
}

async function runPreview() {
  if (!previewForm.value.ip.trim()) {
    previewError.value = tr('请输入要测试的 IP 地址。')
    return
  }
  previewLoading.value = true
  previewError.value = ''
  previewResult.value = null
  try {
    const domains = previewForm.value.domains_text
      .split(/[\r\n,，\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
    const response = await http.post('/api/tag-rules/preview', {
      ip: previewForm.value.ip.trim(),
      asn: previewForm.value.asn.trim() || null,
      domains,
      is_cdn: Boolean(previewForm.value.is_cdn),
    })
    previewResult.value = response.data?.data || null
  } catch (error) {
    previewError.value = apiMessage(error, tr('策略试运行失败。'))
  } finally {
    previewLoading.value = false
  }
}

onMounted(loadRules)
</script>

<template>
  <section class="card border border-base-300 bg-base-100 shadow-sm">
    <ConfirmDialog ref="confirmDialog" />
    <div class="card-body gap-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 class="card-title text-base">{{ tr('自动标签策略') }}</h2>
          <p class="text-xs opacity-60">{{ tr('在扫描与 DNS 入库阶段按 IP/CIDR 段、ASN 段或域名后缀自动打标；人工标签优先且不覆盖互斥风险属性。') }}</p>
        </div>
        <button type="button" class="btn btn-neutral btn-sm" :disabled="saving || tags.length === 0" @click="openRuleDialog()">{{ tr('新建策略') }}</button>
      </div>

      <div v-if="errorMessage" role="alert" class="alert alert-error text-sm"><span>{{ errorMessage }}</span></div>
      <div v-if="successMessage" role="status" class="alert alert-success text-sm"><span>{{ successMessage }}</span></div>

      <div v-if="loading" class="flex justify-center py-8"><span class="loading loading-spinner loading-md"></span></div>
      <div v-else-if="rules.length" class="overflow-x-auto rounded-lg border border-base-300">
        <table class="table table-zebra table-sm">
          <thead>
            <tr>
              <th>{{ tr('策略名称') }}</th>
              <th>{{ tr('匹配维度') }}</th>
              <th>{{ tr('匹配条件') }}</th>
              <th>{{ tr('目标标签') }}</th>
              <th class="text-right">{{ tr('有效期') }}</th>
              <th class="text-right">{{ tr('优先级') }}</th>
              <th>{{ tr('状态') }}</th>
              <th class="text-right">{{ tr('操作') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="rule in rules" :key="rule.id">
              <td>
                <div class="font-medium">{{ rule.name }}</div>
                <div v-if="rule.description" class="max-w-xs truncate text-xs opacity-60" :title="rule.description">{{ rule.description }}</div>
              </td>
              <td>
                <span class="badge badge-outline badge-sm">{{ matchKindLabel(rule.match_kind) }}</span>
                <span v-if="rule.match_kind === 'domain_suffix' && rule.options?.skip_cdn" class="badge badge-ghost badge-xs ml-1">{{ tr('跳过CDN') }}</span>
              </td>
              <td class="max-w-xs font-mono text-xs">
                <span class="block truncate" :title="(rule.match_values || []).join(', ')">
                  {{ (rule.match_values || []).slice(0, 3).join(', ') }}<template v-if="(rule.match_values || []).length > 3"> +{{ rule.match_values.length - 3 }}</template>
                </span>
              </td>
              <td><AssetTags :tags="[{ id: rule.tag_id, name: rule.tag_name, kind: rule.tag_kind }]" /></td>
              <td class="text-right text-xs tabular-nums">{{ rule.ttl_months > 0 ? tr('{0} 个月', [rule.ttl_months]) : tr('永不过期') }}</td>
              <td class="text-right font-mono text-xs tabular-nums">{{ rule.priority }}</td>
              <td>
                <input type="checkbox" class="toggle toggle-xs toggle-success" :checked="rule.enabled" :disabled="saving" @change="toggleRule(rule)" />
              </td>
              <td class="text-right">
                <div class="inline-flex gap-1">
                  <button type="button" class="btn btn-ghost btn-xs" :disabled="saving" @click="openRuleDialog(rule)">{{ tr('编辑') }}</button>
                  <button type="button" class="btn btn-ghost btn-xs text-error" :disabled="saving" @click="deleteRule(rule)">{{ tr('删除') }}</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="py-6 text-center text-sm opacity-60">{{ tr('暂未配置自动标签策略。') }}</p>

      <div class="rounded-lg bg-base-200/60 p-4">
        <h3 class="text-sm font-semibold">{{ tr('策略试运行（Dry-Run）') }}</h3>
        <p class="mt-0.5 text-xs opacity-60">{{ tr('输入示例 IP、ASN 和关联域名，即时验证已启用策略的命中与优先级裁决结果（不写入数据库）。') }}</p>
        <form class="mt-3 grid gap-2 sm:grid-cols-4" @submit.prevent="runPreview">
          <input v-model="previewForm.ip" class="input input-bordered input-sm font-mono" :placeholder="tr('IP 地址，如 10.20.1.1')" />
          <input v-model="previewForm.asn" class="input input-bordered input-sm font-mono" :placeholder="tr('ASN（可选），如 AS4134')" />
          <input v-model="previewForm.domains_text" class="input input-bordered input-sm font-mono" :placeholder="tr('域名（可选，逗号分隔）')" />
          <div class="flex items-center justify-between gap-2">
            <label class="label cursor-pointer gap-1.5 py-0 text-xs">
              <input v-model="previewForm.is_cdn" type="checkbox" class="checkbox checkbox-xs" />
              <span>{{ tr('模拟CDN') }}</span>
            </label>
            <button type="submit" class="btn btn-outline btn-sm" :disabled="previewLoading">{{ tr('测试命中') }}</button>
          </div>
        </form>
        <div v-if="previewError" role="alert" class="alert alert-error mt-3 text-xs"><span>{{ previewError }}</span></div>
        <div v-if="previewResult" class="mt-3 text-sm">
          <div v-if="previewResult.matches?.length" class="flex flex-wrap items-center gap-2">
            <span class="text-xs opacity-70">{{ tr('命中结果：') }}</span>
            <span v-for="hit in previewResult.matches" :key="`${hit.rule_id}-${hit.tag_id}`" class="inline-flex items-center gap-1 rounded border border-base-300 bg-base-100 px-2 py-1 text-xs">
              <AssetTags :tags="[{ id: hit.tag_id, name: hit.tag_name, kind: hit.tag_kind }]" size="xs" />
              <span class="opacity-70">{{ hit.rule_name }} ({{ matchKindLabel(hit.match_kind) }})</span>
            </span>
          </div>
          <p v-else class="text-xs opacity-65">{{ tr('未命中任何已启用的自动标签策略。') }}</p>
        </div>
      </div>
    </div>

    <dialog ref="dialogRef" class="modal">
      <div class="modal-box max-w-2xl">
        <h3 class="text-lg font-bold">{{ ruleForm.id ? tr('编辑自动标签策略') : tr('新建自动标签策略') }}</h3>
        <div v-if="errorMessage" role="alert" class="alert alert-error mt-4 text-sm"><span>{{ errorMessage }}</span></div>
        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${fieldId}-name`">{{ tr('策略名称') }}</label></legend>
            <input :id="`${fieldId}-name`" v-model="ruleForm.name" maxlength="64" class="input input-bordered w-full" />
          </fieldset>
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${fieldId}-kind`">{{ tr('匹配维度') }}</label></legend>
            <select :id="`${fieldId}-kind`" v-model="ruleForm.match_kind" class="select select-bordered w-full">
              <option v-for="opt in matchKindOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </fieldset>
          <fieldset class="fieldset min-w-0 w-full">
            <legend class="fieldset-legend"><label :for="`${fieldId}-tag`">{{ tr('目标标签') }}</label></legend>
            <select :id="`${fieldId}-tag`" v-model="ruleForm.tag_id" class="select select-bordered w-full">
              <option disabled value="">{{ tr('请选择') }}</option>
              <optgroup v-for="category in categories" :key="category.id" :label="category.name">
                <option v-for="tag in tags.filter((item) => item.category_id === category.id)" :key="tag.id" :value="tag.id">{{ tag.name }}</option>
              </optgroup>
            </select>
          </fieldset>
          <div class="grid grid-cols-2 gap-2">
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${fieldId}-ttl`">{{ tr('过期月数（0=永不过期）') }}</label></legend>
              <input :id="`${fieldId}-ttl`" v-model.number="ruleForm.ttl_months" type="number" min="0" max="120" class="input input-bordered w-full" />
            </fieldset>
            <fieldset class="fieldset min-w-0 w-full">
              <legend class="fieldset-legend"><label :for="`${fieldId}-priority`">{{ tr('优先级（越小越优先）') }}</label></legend>
              <input :id="`${fieldId}-priority`" v-model.number="ruleForm.priority" type="number" min="-10000" max="10000" class="input input-bordered w-full" />
            </fieldset>
          </div>
          <fieldset class="fieldset min-w-0 w-full sm:col-span-2">
            <legend class="fieldset-legend"><label :for="`${fieldId}-values`">{{ tr('匹配条件（每行一项，最多 512 项）') }}</label></legend>
            <textarea :id="`${fieldId}-values`" v-model="ruleForm.match_values_text" rows="5" class="textarea textarea-bordered w-full font-mono text-xs" :placeholder="matchPlaceholder(ruleForm.match_kind)"></textarea>
          </fieldset>
          <fieldset class="fieldset min-w-0 w-full sm:col-span-2">
            <legend class="fieldset-legend"><label :for="`${fieldId}-desc`">{{ tr('描述') }}</label></legend>
            <input :id="`${fieldId}-desc`" v-model="ruleForm.description" maxlength="256" class="input input-bordered w-full" />
          </fieldset>
          <div class="flex flex-wrap items-center gap-4 sm:col-span-2">
            <label class="label cursor-pointer gap-2">
              <input v-model="ruleForm.enabled" type="checkbox" class="toggle toggle-sm toggle-success" />
              <span class="text-sm">{{ tr('启用该策略') }}</span>
            </label>
            <label v-if="ruleForm.match_kind === 'domain_suffix'" class="label cursor-pointer gap-2">
              <input v-model="ruleForm.skip_cdn" type="checkbox" class="checkbox checkbox-sm" />
              <span class="text-sm">{{ tr('跳过已识别的 CDN 节点 IP') }}</span>
            </label>
          </div>
        </div>
        <div class="modal-action">
          <button type="button" class="btn btn-ghost" :disabled="saving" @click="dialogRef?.close()">{{ tr('取消') }}</button>
          <button type="button" class="btn btn-neutral" :disabled="saving" @click="saveRule">{{ tr('保存') }}</button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop"><button>{{ tr('关闭') }}</button></form>
    </dialog>
  </section>
</template>
