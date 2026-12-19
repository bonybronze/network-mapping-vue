<script setup>
import { computed, onMounted, ref } from 'vue'
import { tr, uiText } from '@/i18n'
import { formatDateTime } from '@/i18n/time'
import AccessVerification from '@/components/AccessVerification.vue'
import AppAlert from '@/components/AppAlert.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import HelpTooltip from '@/components/HelpTooltip.vue'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import { withAccountVerification } from '@/utils/accountVerification.js'
import http from '@/utils/http'

const endpoint = '/api/config/sso'
const verification = ref(null)
const confirmDialog = ref(null)
const draftForm = ref(null)
const secretForm = ref(null)
const status = ref(null)
const document = ref(null)
const reason = ref('')
const secret = ref('')
const secretReason = ref('')
const revisions = ref(null)
const transitionReason = ref('')
const rollbackRevision = ref('')
const action = ref('')
const conflict = ref(false)
const alert = ref(null)
const invitedEmail = ref('')
const registrationLink = ref('')
const pilotBound = ref(null)
const fields = [
  { key: 'display_name', label: '登录入口名称', limit: 100, type: 'text' },
  { key: 'issuer', label: 'OIDC Issuer', help: '身份提供方公布的签发者地址。请按原值填写。', limit: 2048, type: 'url' },
  { key: 'client_id', label: '客户端 ID', limit: 256, type: 'text' },
  { key: 'redirect_uri', label: '回调地址', help: '在身份提供方登记此 HTTPS 地址，路径为 /api/auth/oidc/callback。', limit: 2048, type: 'url' },
  { key: 'username_claim', label: '用户名字段名', help: '填写 ID Token 顶层的用户名声明名称，默认 preferred_username。', limit: 256, type: 'text' },
  { key: 'email_claim', label: '邮箱字段名', help: '填写 ID Token 顶层的邮箱声明名称，默认 email。邮箱仍需通过 email_verified 验证。', limit: 256, type: 'text' },
  { key: 'web_origin', label: '前端 HTTPS 来源', help: '浏览器完成登录后返回的前端来源，仅包含协议、主机和可选端口。', limit: 512, type: 'url' },
]

let saved = ''
const draftDirty = computed(() => document.value !== null && (JSON.stringify(document.value) !== saved || !!reason.value))
const secretDirty = computed(() => !!secret.value || !!secretReason.value)
const dirty = computed(() => draftDirty.value || secretDirty.value)

function apply(data) {
  status.value = data
  document.value = {
    username_claim: 'preferred_username',
    email_claim: 'email',
    ...(data.draft.document ?? {
      display_name: '',
      issuer: '',
      client_id: '',
      client_authentication: 'client_secret_basic',
      redirect_uri: '',
      web_origin: '',
      session_ttl_seconds: 28800,
      registration_mode: 'invitation',
    }),
  }
  saved = JSON.stringify(document.value)
  conflict.value = false
  reason.value = ''
  secret.value = ''
  secretReason.value = ''
  revisions.value = null
  registrationLink.value = ''
  pilotBound.value = null
  if (data.draft.document && data.draft.secret_version) void loadPilotStatus(data.revision)
}

async function loadPilotStatus(revision) {
  try {
    const { data } = await http.get(endpoint + '/pilot', { params: { revision } })
    if (status.value?.revision === revision) pilotBound.value = data.data.bound
  } catch (error) {
    if (status.value?.revision === revision) failure(error, '企业身份状态加载失败')
  }
}

function failure(error, title) {
  alert.value = {
    type: 'error',
    title: tr(title),
    description: uiText(error.response?.data?.message || '请检查网络连接后重试。'),
  }
}

async function load() {
  if (action.value) return
  if (dirty.value && !await confirmDialog.value.ask({
    message: tr('重新加载会放弃未保存的修改，是否继续？'),
    confirmText: tr('放弃修改'),
  })) return
  action.value = 'load'
  alert.value = null
  try {
    apply((await http.get(endpoint, { timeout: 10000 })).data.data)
  } catch (error) {
    failure(error, '配置读取失败')
  } finally {
    action.value = ''
  }
}

async function save(credential = false) {
  const form = credential ? secretForm.value : draftForm.value
  if (action.value || conflict.value || !form?.reportValidity()) return false
  action.value = 'save'
  alert.value = null
  const payload = {
    expected_revision: status.value.revision,
    change_reason: (credential ? secretReason.value : reason.value).trim(),
    ...(credential ? { secret: secret.value } : { document: document.value }),
  }
  const url = credential ? endpoint + '/secret' : endpoint
  const submit = () => http.put(url, payload, { timeout: 10000 })
  try {
    let response
    try {
      response = await submit()
    } catch (error) {
      if (error.response?.data?.code !== 'step_up_required') throw error
      if (!await verification.value.verify('sso_configuration')) return false
      response = await submit()
    }
    apply(response.data.data)
    alert.value = { type: 'success', title: tr(credential ? '客户端密钥已保存' : 'SSO 草稿已保存') }
    return true
  } catch (error) {
    conflict.value = error.response?.status === 409
    failure(error, '配置保存失败')
    return false
  } finally {
    action.value = ''
  }
}

async function validate(probe = false) {
  if (action.value) return
  action.value = 'validate'
  alert.value = null
  try {
    await http.post(endpoint + '/validate', { revision: status.value.revision, probe }, { timeout: 15000 })
    alert.value = { type: 'success', title: tr(probe ? '身份提供方连接校验通过' : '草稿和密钥已通过本地校验') }
  } catch (error) {
    failure(error, '本地校验失败')
  } finally {
    action.value = ''
  }
}

async function startPilot(operation, revision = status.value.revision) {
  if (action.value || dirty.value) return
  action.value = operation
  alert.value = null
  try {
    const response = await withAccountVerification(
      () => http.post(endpoint + '/pilot', { revision, action: operation }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (response) window.location.assign(response.data.data.url)
  } catch (error) {
    failure(error, operation === 'bind' ? '绑定试点身份失败' : '创建试登失败')
  } finally {
    action.value = ''
  }
}

async function createRegistrationInvitation() {
  if (action.value || !status.value?.active_revision || !invitedEmail.value) return
  action.value = 'invite'
  registrationLink.value = ''
  alert.value = null
  try {
    const response = await withAccountVerification(
      () => http.post(endpoint + '/registration-invitations', {
        email: invitedEmail.value,
        active_revision: status.value.active_revision,
      }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (response) registrationLink.value = response.data.data.link
  } catch (error) {
    failure(error, '创建注册邀请失败')
  } finally {
    action.value = ''
  }
}

async function transition(operation, label) {
  const changeReason = transitionReason.value.trim()
  if (action.value || !changeReason) return
  if (!await confirmDialog.value.ask({ message: tr(label), confirmText: tr('确认') })) return
  action.value = operation
  try {
    const response = await withAccountVerification(
      () => http.post(endpoint + '/' + operation, {
        expected_revision: status.value.revision,
        revision: operation === 'rollback' ? rollbackRevision.value : status.value.revision,
        change_reason: changeReason,
      }),
      purpose => verification.value.verify(purpose), 'sso_configuration',
    )
    if (response) {
      apply(response.data.data)
      transitionReason.value = ''
      rollbackRevision.value = ''
      alert.value = { type: 'success', title: tr('SSO 状态已更新') }
    }
  } catch (error) {
    failure(error, '配置保存失败')
  } finally {
    action.value = ''
  }
}

async function toggleHistory() {
  if (action.value) return
  if (revisions.value) {
    revisions.value = null
    return
  }
  action.value = 'history'
  try {
    revisions.value = (await http.get(endpoint + '/revisions', { timeout: 10000 })).data.data.revisions
  } catch (error) {
    failure(error, '配置读取失败')
  } finally {
    action.value = ''
  }
}

useUnsavedChanges(dirty, () => save(secretDirty.value), confirmDialog)
onMounted(async () => {
  await load()
  const outcome = new URLSearchParams(window.location.search).get('oidc')
  if (outcome === 'trial_passed') {
    alert.value = { type: 'success', title: tr('企业登录试登成功') }
  } else if (outcome === 'pilot_bound') {
    alert.value = { type: 'success', title: tr('试点身份已绑定，可以试登') }
  } else if (outcome === 'local_failed') {
    alert.value = { type: 'error', title: tr('企业单点登录失败'), description: tr('试登时请选择已绑定的企业身份，并确认身份提供方返回用户名和已验证邮箱。') }
  }
})
</script>

<template>
  <div class="page-shell space-y-5">
    <ConfirmDialog ref="confirmDialog" />
    <AccessVerification ref="verification" />
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="page-title">{{ tr('单点登录') }}</h1>
      <button type="button" class="btn btn-outline btn-sm" :disabled="!!action" @click="load">{{ tr('重新加载') }}</button>
    </div>

    <AppAlert v-if="alert" :type="alert.type" :title="alert.title" :description="alert.description" @close="alert = null" />
    <p v-if="action === 'load'" role="status"><span class="loading loading-spinner loading-sm" /> {{ tr('正在加载…') }}</p>

    <template v-if="status">
      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <dl class="grid gap-3 text-sm sm:grid-cols-3">
          <div><dt class="opacity-60">{{ tr('SSO 状态') }}</dt><dd>{{ status.active_revision ?? tr('未启用') }}</dd></div>
          <div><dt class="opacity-60">{{ tr('草稿修订') }}</dt><dd>{{ status.revision }}</dd></div>
          <div><dt class="opacity-60">{{ tr('客户端密钥版本') }}</dt><dd>{{ status.draft.secret_version ?? tr('未配置') }}</dd></div>
        </dl>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || !status.draft.secret_version" @click="validate()">{{ tr('本地校验') }}</button>
          <button type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || !status.draft.secret_version" @click="validate(true)">{{ tr('连接校验') }}</button>
          <button type="button" class="btn btn-outline btn-sm" :disabled="!!action" :aria-expanded="!!revisions" @click="toggleHistory">{{ tr('修订历史') }}</button>
        </div>
        <div v-if="revisions" class="overflow-x-auto">
          <table class="table table-sm table-fixed sm:table-auto">
            <caption class="sr-only">{{ tr('修订历史') }}</caption>
            <thead>
              <tr class="break-words">
                <th class="w-[18%] sm:w-auto">{{ tr('修订') }}</th>
                <th>{{ tr('时间') }}</th>
                <th>{{ tr('变更原因') }}</th>
                <th>{{ tr('密钥版本') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in revisions" :key="item.revision">
                <td>{{ item.revision }}</td>
                <td class="break-words sm:whitespace-nowrap">{{ formatDateTime(item.changed_at) }}</td>
                <td class="max-w-80 break-all whitespace-normal">{{ item.revision === 1 ? tr('initial disabled SSO draft') : item.change_reason }}</td>
                <td>{{ item.draft.secret_version ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card gap-4 border border-base-300 bg-base-100 p-5">
        <h2 class="text-lg font-semibold">{{ tr('登录入口') }}</h2>
        <p class="text-sm opacity-70">{{ tr('先校验身份提供方连接，再绑定试点账户。用已绑定的企业身份完成试登后即可启用。') }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || pilotBound !== false" @click="startPilot('bind')">{{ tr('绑定试点身份') }}</button>
          <button type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || pilotBound !== true" @click="startPilot('trial')">{{ tr('发起试登') }}</button>
          <span v-if="status.trial_passed" class="text-sm text-success">{{ tr('当前草稿已通过试登') }}</span>
          <span v-else-if="pilotBound === true" class="text-sm opacity-70">{{ tr('试点身份已绑定，可以试登') }}</span>
        </div>
        <fieldset class="grid gap-4 sm:grid-cols-2" :disabled="!!action">
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('变更原因') }}</span>
            <input v-model.trim="transitionReason" class="input input-bordered w-full" maxlength="500" />
          </label>
          <label v-if="status.active_revision" class="block">
            <span class="mb-2 block text-sm">{{ tr('回滚修订') }}</span>
            <input v-model.number="rollbackRevision" class="input input-bordered w-full" type="number" min="1" />
          </label>
        </fieldset>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-neutral btn-sm" :disabled="!!action || dirty || !status.trial_passed || !transitionReason" @click="transition('activate', '启用当前已通过试登的 SSO 草稿？')">{{ tr('启用 SSO') }}</button>
          <button v-if="status.active_revision && rollbackRevision" type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty" @click="startPilot('trial', rollbackRevision)">{{ tr('试登回滚修订') }}</button>
          <button v-if="status.active_revision" type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || !transitionReason || !rollbackRevision" @click="transition('rollback', '回滚到输入的 SSO 修订？')">{{ tr('回滚') }}</button>
          <button v-if="status.active_revision" type="button" class="btn btn-outline btn-sm" :disabled="!!action || dirty || !transitionReason" @click="transition('disable', '暂停新的企业单点登录？')">{{ tr('暂停 SSO') }}</button>
        </div>
      </div>

      <form v-if="status.active_revision" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="createRegistrationInvitation">
        <h2 class="text-lg font-semibold">{{ tr('邀请新用户注册') }}</h2>
        <label class="block max-w-lg">
          <span class="mb-2 block text-sm">{{ tr('受邀邮箱') }}</span>
          <input v-model.trim="invitedEmail" class="input input-bordered w-full" type="email" maxlength="320" required :disabled="!!action" />
        </label>
        <button type="submit" class="btn btn-neutral btn-sm self-start" :disabled="!!action">{{ tr('生成注册邀请链接') }}</button>
        <label v-if="registrationLink" class="block">
          <span class="mb-2 block text-sm">{{ tr('邀请链接有效期为 15 分钟，只能使用一次。') }}</span>
          <input :value="registrationLink" class="input input-bordered w-full" readonly @focus="$event.target.select()" />
        </label>
      </form>

      <form ref="draftForm" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save()">
        <h2 class="text-lg font-semibold">{{ tr('SSO 草稿') }}</h2>
        <fieldset class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="!!action || secretDirty">
          <div v-for="field in fields" :key="field.key" class="min-w-0">
            <div class="mb-2 flex items-center gap-2 text-sm">
              <HelpTooltip v-if="field.help" :content="tr(field.help)">
                <label :for="'sso-' + field.key" class="cursor-help">{{ tr(field.label) }}</label>
              </HelpTooltip>
              <label v-else :for="'sso-' + field.key">{{ tr(field.label) }}</label>
            </div>
            <input :id="'sso-' + field.key" v-model.trim="document[field.key]" class="input input-bordered w-full" :type="field.type" :maxlength="field.limit" required />
          </div>
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('客户端认证方式') }}</span>
            <select v-model="document.client_authentication" class="select select-bordered w-full">
              <option value="client_secret_basic">client_secret_basic</option>
              <option value="client_secret_post">client_secret_post</option>
            </select>
          </label>
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('会话时长上限（秒）') }}</span>
            <input v-model.number="document.session_ttl_seconds" class="input input-bordered w-full" type="number" min="60" max="28800" required />
          </label>
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('SSO 注册模式') }}</span>
            <select v-model="document.registration_mode" class="select select-bordered w-full">
              <option value="invitation">{{ tr('邀请注册') }}</option>
              <option value="automatic">{{ tr('自动注册') }}</option>
            </select>
          </label>
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('变更原因') }}</span>
            <input v-model.trim="reason" class="input input-bordered w-full" maxlength="500" required />
          </label>
        </fieldset>
        <button type="submit" class="btn btn-neutral btn-sm self-start" :disabled="!!action || conflict || secretDirty || !draftDirty">{{ tr('保存草稿') }}</button>
      </form>

      <form v-if="status.draft.document" ref="secretForm" class="card gap-4 border border-base-300 bg-base-100 p-5" @submit.prevent="save(true)">
        <h2 class="text-lg font-semibold">{{ tr('客户端密钥') }}</h2>
        <fieldset class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="!!action || draftDirty">
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('新客户端密钥') }}</span>
            <input v-model="secret" class="input input-bordered w-full" type="password" autocomplete="new-password" maxlength="2048" required />
          </label>
          <label class="block">
            <span class="mb-2 block text-sm">{{ tr('变更原因') }}</span>
            <input v-model.trim="secretReason" class="input input-bordered w-full" maxlength="500" required />
          </label>
        </fieldset>
        <button type="submit" class="btn btn-neutral btn-sm self-start" :disabled="!!action || conflict || draftDirty || !secretDirty">{{ tr('保存密钥') }}</button>
      </form>
    </template>
  </div>
</template>
