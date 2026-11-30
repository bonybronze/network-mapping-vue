<script setup>
import { computed } from 'vue'
import { tr } from '@/i18n'
import { formatDateTime } from '@/i18n/time.js'

const config = defineModel({ required: true })
const props = defineProps({
  resolvers: { type: Array, default: () => [] },
  status: { type: Object, default: null },
  loading: Boolean,
  loadError: { type: String, default: '' },
  commonPorts: { type: String, default: '' },
  maxPortAddresses: { type: Number, required: true },
})
defineEmits(['refresh'])

const fields = [
  { key: 'discovery_interval_seconds', get label() { return tr('发现周期（秒）') }, min: 300, max: 2592000 },
  { key: 'dns_refresh_seconds', get label() { return tr('DNS 复查周期（秒）') }, min: 300, max: 2592000 },
  { key: 'port_refresh_seconds', get label() { return tr('端口复扫周期（秒）') }, min: 300, max: 31536000 },
  { key: 'retry_seconds', get label() { return tr('失败重试间隔（秒）') }, min: 30, max: 86400 },
  { key: 'max_active_discoveries', get label() { return tr('发现作业上限') }, min: 1, max: 32 },
  { key: 'max_active_dns_tasks', get label() { return tr('DNS 任务上限') }, min: 1, max: 1000 },
  { key: 'max_active_port_tasks', get label() { return tr('端口任务上限') }, min: 1, max: 1000 },
  { key: 'dns_batch_size', get label() { return tr('每批 DNS 域名数') }, min: 1, max: 1000 },
  { key: 'port_batch_size', get label() { return tr('每批端口扫描地址数') }, min: 1, max: 500 },
]

const modes = {
  get paused() { return tr('暂停') },
  get discover() { return tr('仅发现') },
  get dns() { return tr('发现并验证 DNS') },
  get scan() { return tr('发现并扫描端口') },
}

const discoveryStatuses = {
  get pending() { return tr('等待发现') },
  get running() { return tr('发现中') },
  get succeeded() { return tr('发现完成') },
  get partial() { return tr('部分完成') },
  get failed() { return tr('发现失败') },
  get cancelled() { return tr('已取消') },
}

const blockedReasons = {
  get domain_excluded() { return tr('根域命中平台排除规则') },
  get resolver_unavailable() { return tr('配置的 DNS 预设不可用') },
  get port_policy_disabled() { return tr('平台 DNS 后续扫描已关闭') },
}

const fromInventory = computed(() => config.value.source === 'inventory')
const availableResolvers = computed(() => props.resolvers.filter((resolver) => resolver.enabled !== false))
const entries = computed(() => {
  const states = props.status?.rules || []
  if (fromInventory.value) {
    return [{ policy: config.value.inventory, state: states.find((state) => state.source === 'inventory'), id: 'inventory' }]
  }
  const byRoot = new Map(states.filter((state) => state.source !== 'inventory').map((state) => [state.root, state]))
  return config.value.rules.map((policy, index) => {
    const root = policy.root.trim().toLowerCase().replace(/\.$/, '')
    return { policy, state: byRoot.get(root), id: `root-${index}` }
  })
})

function addRule() {
  config.value.rules.push({
    root: '',
    mode: 'discover',
    certificate_transparency: false,
    excluded_domains_text: '',
    authorized_cidrs_text: '',
    resolver_id: '',
    ports: '',
  })
}
</script>

<template>
  <section id="automatic-domain-settings" class="space-y-3 rounded-lg border border-base-300 p-4">
    <label class="flex items-center justify-between gap-4">
      <span>
        <span class="block font-semibold">{{ tr('域名自动发现') }}</span>
        <span class="block text-xs opacity-60">{{ tr('按配置发现域名、验证 DNS 或创建端口扫描任务。') }}</span>
      </span>
      <input v-model="config.enabled" type="checkbox" class="toggle" />
    </label>

    <div class="grid gap-3 md:grid-cols-2">
      <fieldset class="fieldset min-w-0">
        <legend class="fieldset-legend"><label for="automatic-domain-source">{{ tr('目标来源') }}</label></legend>
        <select id="automatic-domain-source" v-model="config.source" class="select select-bordered">
          <option value="inventory">{{ tr('自动枚举') }}</option>
          <option value="roots">{{ tr('指定根域') }}</option>
        </select>
        <p class="text-xs opacity-60">
          {{ fromInventory ? tr('从已有 DNS 地址记录中枚举授权网段内的域名。') : tr('按指定根域发现其下属域名。') }}
        </p>
      </fieldset>
    </div>

    <template v-if="!fromInventory">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h5 class="font-semibold">{{ tr('受管根域') }}</h5>
        <button type="button" class="btn btn-outline btn-sm" :disabled="config.rules.length >= 32" @click="addRule">{{ tr('添加根域') }}</button>
      </div>
      <p v-if="!entries.length" class="text-sm opacity-60">{{ tr('尚未添加根域。') }}</p>
    </template>

    <div v-for="({ policy, state, id }, index) in entries" :key="id" class="space-y-3" :class="{ 'border-t border-base-300 pt-3': !fromInventory }">
      <div class="grid gap-3 md:grid-cols-2">
        <fieldset v-if="!fromInventory" class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`automatic-domain-${id}`">{{ tr('根域') }}</label></legend>
          <input :id="`automatic-domain-${id}`" v-model.trim="policy.root" type="text" class="input input-bordered" placeholder="example.com" maxlength="253" />
        </fieldset>
        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`automatic-domain-mode-${id}`">{{ tr('运行模式') }}</label></legend>
          <select :id="`automatic-domain-mode-${id}`" v-model="policy.mode" class="select select-bordered">
            <option v-for="(label, mode) in modes" :key="mode" :value="mode">{{ label }}</option>
          </select>
        </fieldset>
        <fieldset v-if="fromInventory || policy.mode === 'dns' || policy.mode === 'scan'" class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`automatic-domain-resolver-${id}`">{{ tr('DNS 解析预设') }}</label></legend>
          <select :id="`automatic-domain-resolver-${id}`" v-model="policy.resolver_id" class="select select-bordered">
            <option value="">{{ tr('扫描器系统解析器') }}</option>
            <option v-if="policy.resolver_id && !availableResolvers.some((resolver) => resolver.id === policy.resolver_id)" :value="policy.resolver_id">{{ policy.resolver_id }} · {{ tr('不可用') }}</option>
            <option v-for="resolver in availableResolvers" :key="resolver.id" :value="resolver.id">{{ resolver.label }} · {{ resolver.ip }}</option>
          </select>
        </fieldset>
        <fieldset v-if="fromInventory || policy.mode === 'scan'" class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`automatic-domain-networks-${id}`">{{ tr('授权网段（CIDR）') }}</label></legend>
          <textarea :id="`automatic-domain-networks-${id}`" v-model="policy.authorized_cidrs_text" class="textarea textarea-bordered font-mono" rows="3" placeholder="192.0.2.0/24" />
        </fieldset>
        <fieldset class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`automatic-domain-excluded-${id}`">{{ fromInventory ? tr('排除域名及其子域') : tr('排除子域及其下级') }}</label></legend>
          <textarea :id="`automatic-domain-excluded-${id}`" v-model="policy.excluded_domains_text" class="textarea textarea-bordered font-mono" rows="3" placeholder="private.example.com" />
        </fieldset>
        <fieldset v-if="policy.mode === 'scan'" class="fieldset min-w-0">
          <legend class="fieldset-legend"><label :for="`automatic-domain-ports-${id}`">{{ tr('端口') }}</label></legend>
          <input :id="`automatic-domain-ports-${id}`" v-model.trim="policy.ports" type="text" class="input input-bordered" :placeholder="commonPorts" />
          <p class="text-xs opacity-60">{{ tr('留空时使用 IP 自动扫描的常用端口。') }}</p>
          <p class="text-xs opacity-60">{{ tr('解析地址还须通过平台「DNS 排除与解析后扫描」的策略。') }}</p>
        </fieldset>
      </div>

      <label v-if="!fromInventory" class="flex items-center justify-between gap-4">
        <span>
          <span class="block font-medium">{{ tr('通过公开证书透明度日志发现子域') }}</span>
          <span class="block text-xs opacity-60">{{ tr('开启后向 crt.sh 提交此根域。内网域名应关闭此项。') }}</span>
        </span>
        <input v-model="policy.certificate_transparency" type="checkbox" class="toggle" />
      </label>

      <div v-if="state" class="space-y-2 rounded-lg border border-base-300 p-3 text-sm">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{{ tr('已知域名 {0} · 待验证 {1}', [state.known_domains, state.waiting_dns]) }}</span>
          <span v-if="state.discovery_status" class="opacity-60">{{ discoveryStatuses[state.discovery_status] }}</span>
          <router-link v-if="state.dns_task_id" :to="'/task/' + state.dns_task_id" class="link link-neutral">{{ tr('最近 DNS 任务') }}</router-link>
          <router-link v-if="state.port_task_id" :to="'/task/' + state.port_task_id" class="link link-neutral">{{ tr('最近端口任务') }}</router-link>
        </div>
        <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-60">
          <span v-if="state.discovery_at">{{ tr('发现更新时间 {0}', [formatDateTime(new Date(state.discovery_at))]) }}</span>
          <span v-if="state.next_discovery_at">{{ tr('下次发现 {0}', [formatDateTime(new Date(state.next_discovery_at))]) }}</span>
        </div>
        <p v-if="state.blocked_reason" class="text-xs text-warning" role="status">{{ blockedReasons[state.blocked_reason] }}</p>
        <p v-if="state.last_error" class="break-words text-xs opacity-60">{{ tr('发现状态详情 {0}', [state.last_error]) }}</p>
      </div>
      <div v-if="!fromInventory" class="flex justify-end">
        <button type="button" class="btn btn-ghost btn-sm text-error" @click="config.rules.splice(index, 1)">{{ tr('删除') }}</button>
      </div>
    </div>

    <p v-if="loadError" class="alert alert-error alert-soft text-sm" role="status">{{ loadError }}</p>
    <div class="flex items-center justify-between gap-3">
      <p v-if="status?.queues" class="text-sm opacity-70" role="status">
        {{ tr('排队或执行中：发现 {0}、DNS {1}、端口 {2}', [status.queues.discovery, status.queues.dns, status.queues.port]) }}
      </p>
      <button type="button" class="btn btn-sm btn-ghost ml-auto" :disabled="loading" @click="$emit('refresh')">{{ tr('刷新') }}</button>
    </div>
    <details class="collapse collapse-arrow rounded-none border-t border-base-300">
      <summary class="collapse-title px-0 text-sm font-medium">{{ tr('调度与队列') }}</summary>
      <div class="collapse-content space-y-3 px-0">
        <p class="text-xs opacity-60">{{ tr('上限包含待执行和执行中的任务，队列腾出容量后继续调度。') }}</p>
        <div class="grid gap-3 md:grid-cols-2">
          <fieldset v-for="field in fields" :key="field.key" class="fieldset min-w-0">
            <legend class="fieldset-legend"><label :for="`automatic-domain-${field.key}`">{{ field.label }}</label></legend>
            <input :id="`automatic-domain-${field.key}`" v-model.number="config[field.key]" type="number" class="input input-bordered" :min="field.min" :max="field.max" />
            <p v-if="field.key === 'port_batch_size' && config.port_batch_size > maxPortAddresses" class="text-xs opacity-60">
              {{ tr('根据「DNS 排除与解析后扫描」策略，每批实际最多 {0} 个地址。', [maxPortAddresses]) }}
            </p>
          </fieldset>
        </div>
      </div>
    </details>
  </section>
</template>
