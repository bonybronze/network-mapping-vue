<script setup>
import { computed, ref } from 'vue'
import { tr } from '@/i18n'
import { formatDateTime } from '@/i18n/time'
import HelpTooltip from '@/components/HelpTooltip.vue'

const props = defineProps({
  application: { type: Object, required: true },
  configuration: { type: Object, required: true },
  busy: Boolean,
  canEdit: Boolean,
  canApprove: Boolean,
})
const emit = defineEmits(['submit', 'approve', 'revoke'])
const field = ref({ external_client_id: '', machine_subject: '', scopes: [], ip: '', expires_days: 90 })
const scopes = computed(() => props.configuration.scopes.filter(scope => props.application.policy.scopes.includes(scope)))
const labels = { pending: '待审批', active: '有效', revoked: '已撤销' }

function submit() {
  const { ip, ...values } = field.value
  emit('submit', {
    ...values,
    scopes: values.scopes.filter(scope => scopes.value.includes(scope)),
    ip_allowlist: ip.split(/[\n,]+/).map(value => value.trim()).filter(Boolean),
    expected_revision: props.application.revision,
  })
}
</script>

<template>
  <section class="mt-6 space-y-4 border-t border-base-300 pt-5">
    <h3 class="text-lg font-semibold">{{ tr('OAuth 客户端绑定') }}</h3>
    <dl class="grid gap-3 text-sm sm:grid-cols-2">
      <div><dt class="opacity-60">{{ tr('OIDC Issuer') }}</dt><dd class="break-all">{{ configuration.issuer }}</dd></div>
      <div><dt class="opacity-60">{{ tr('资源受众') }}</dt><dd class="break-all">{{ configuration.audience }}</dd></div>
      <div><dt class="opacity-60">{{ tr('令牌端点') }}</dt><dd class="break-all">{{ configuration.token_url }}</dd></div>
    </dl>
    <form v-if="canEdit && application.status === 'active'" class="space-y-3" @submit.prevent="submit">
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="block">
          <span class="mb-1 block text-sm">{{ tr('客户端 ID') }}</span>
          <input v-model.trim="field.external_client_id" class="input input-bordered w-full" maxlength="256" required :disabled="busy" />
        </label>
        <label class="block">
          <span class="mb-1 block text-sm"><HelpTooltip :content="tr('访问令牌中 sub 声明的期望值，用于标识发起调用的机器主体；它不同于 OAuth 客户端 ID，通常由身份提供方为该客户端或服务账号配置。')">{{ tr('机器主体（sub）') }}</HelpTooltip></span>
          <input v-model.trim="field.machine_subject" class="input input-bordered w-full" maxlength="256" required :disabled="busy" />
        </label>
        <label class="block">
          <span class="mb-1 block text-sm">{{ tr('有效期（天）') }}</span>
          <input v-model.number="field.expires_days" class="input input-bordered w-full" type="number" min="1" max="365" required :disabled="busy" />
        </label>
        <label class="block">
          <span class="mb-1 block text-sm">{{ tr('来源 CIDR') }}</span>
          <textarea v-model="field.ip" class="textarea textarea-bordered w-full" rows="2" :disabled="busy" />
        </label>
      </div>
      <fieldset class="flex flex-wrap gap-3">
        <legend class="mb-2 text-sm">{{ tr('权限') }}</legend>
        <label v-for="scope in scopes" :key="scope" class="flex items-center gap-2 text-xs">
          <input v-model="field.scopes" :value="scope" type="checkbox" class="checkbox checkbox-sm" :disabled="busy" />
          <span>{{ scope }}</span>
        </label>
      </fieldset>
      <button class="btn btn-neutral btn-sm" type="submit" :disabled="busy || !field.scopes.length">{{ tr('提交审批') }}</button>
    </form>
    <div v-if="configuration.items.length" class="overflow-x-auto">
      <table class="table table-sm">
        <thead><tr><th>{{ tr('客户端 ID') }}</th><th>{{ tr('状态') }}</th><th>{{ tr('到期') }}</th><th>{{ tr('权限') }}</th><th /></tr></thead>
        <tbody>
          <tr v-for="binding in configuration.items" :key="binding.id">
            <td class="max-w-52 break-all">{{ binding.external_client_id }}<p class="text-xs opacity-60">{{ binding.machine_subject }}</p></td>
            <td><span class="badge badge-outline badge-sm">{{ tr(labels[binding.status]) }}</span></td>
            <td>{{ formatDateTime(binding.expires_at) }}</td>
            <td class="max-w-52 break-words">{{ binding.scopes.join(', ') }}</td>
            <td v-if="canApprove" class="whitespace-nowrap">
              <button v-if="binding.status === 'pending'" class="btn btn-xs" type="button" :disabled="busy" @click="emit('approve', binding)">{{ tr('批准') }}</button>
              <button v-if="binding.status !== 'revoked'" class="btn btn-ghost btn-xs text-error" type="button" :disabled="busy" @click="emit('revoke', binding)">{{ tr('撤销') }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="text-sm opacity-60">{{ tr('暂无 OAuth 绑定') }}</p>
  </section>
</template>
